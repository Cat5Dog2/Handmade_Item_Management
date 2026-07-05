import type {
  ProductStatus,
  ProductUpdateInput
} from "@handmade/shared";
import { normalizeProductStatus, productUpdateInputSchema } from "@handmade/shared";
import type { Firestore, Timestamp } from "firebase-admin/firestore";
import { Timestamp as FirestoreTimestamp } from "firebase-admin/firestore";
import type { ZodError } from "zod";
import { createApiError, createValidationError } from "../errors/api-errors";
import { getFirestoreDb } from "../firebase/firebase-admin";
import {
  assertDocumentExists,
  getAvailableCustomer,
  type CustomerAvailabilityDocument,
  type SnapshotLike
} from "../guards/firestore-business-guards";

interface ProductImageDocument {
  displayPath: string;
  imageId: string;
  isPrimary: boolean;
  sortOrder: number;
  thumbnailPath: string;
}

interface ProductDocument {
  categoryId: string;
  createdAt: Timestamp;
  deletedAt: Timestamp | null;
  description: string;
  images?: ProductImageDocument[] | null;
  isCustomOrder?: boolean;
  isLimitedStock?: boolean;
  isDeleted: boolean;
  name: string;
  price: number;
  productId: string;
  qrCodeValue: string;
  soldAt: Timestamp | null;
  soldCustomerId?: string | null;
  soldCustomerNameSnapshot?: string | null;
  status: ProductStatus;
  tagIds: string[];
  updatedAt: Timestamp;
}

interface FirestoreTransactionLike {
  get(reference: unknown): Promise<SnapshotLike<unknown>>;
  set(reference: unknown, data: unknown): void;
}

interface UpdateProductOptions {
  db?: Firestore;
  now?: () => Timestamp;
}

export interface ProductUpdateResult {
  changedFields: string[];
  productId: string;
  updatedAt: string;
}

function toValidationErrorDetails(error: ZodError<ProductUpdateInput>) {
  return error.issues.map((issue) => ({
    field: typeof issue.path[0] === "string" ? issue.path[0] : "requestBody",
    message: issue.message
  }));
}

function createPrimaryImageError() {
  return createValidationError([
    {
      field: "primaryImageId",
      message: "対象の画像が見つかりません。"
    }
  ]);
}

function normalizeImages(
  images: ProductImageDocument[],
  primaryImageId: string | null
) {
  if (primaryImageId === null) {
    return images.map((image) => ({
      ...image,
      isPrimary: false
    }));
  }

  const hasPrimaryImage = images.some(
    (image) => image.imageId === primaryImageId
  );

  if (!hasPrimaryImage) {
    throw createPrimaryImageError();
  }

  return images.map((image) => ({
    ...image,
    isPrimary: image.imageId === primaryImageId
  }));
}

function getCurrentPrimaryImageId(images?: ProductImageDocument[] | null) {
  return images?.find((image) => image.isPrimary)?.imageId ?? null;
}

// 既に商品へ紐づいている顧客はアーカイブ済みでも維持し、販売時点の名前スナップショットを保持する。
// 利用可否の検証とスナップショットの更新は、顧客を新規設定・変更した場合のみ行う。
async function resolveSoldCustomerNameSnapshot(
  transaction: FirestoreTransactionLike,
  db: Firestore,
  soldCustomerId: string,
  product: ProductDocument
) {
  const customerReference = db.collection("customers").doc(soldCustomerId);

  if (soldCustomerId === (product.soldCustomerId ?? null)) {
    const customerSnapshot = await assertDocumentExists(
      transaction,
      customerReference,
      {
        code: "CUSTOMER_NOT_FOUND",
        field: "soldCustomerId",
        message: "指定した顧客が見つかりません。顧客を選び直してください。"
      }
    );
    const customer = customerSnapshot.data() as CustomerAvailabilityDocument;

    return product.soldCustomerNameSnapshot ?? customer.name;
  }

  const customer = await getAvailableCustomer(transaction, customerReference, {
    archivedDetailMessage: "アーカイブ済み顧客は指定できません。",
    archivedMessage:
      "選択した顧客は現在利用できません。別の顧客を選び直してください。",
    field: "soldCustomerId",
    notFoundDetailMessage: "指定した顧客が見つかりません。",
    notFoundMessage: "指定した顧客が見つかりません。顧客を選び直してください。"
  });

  return customer.name;
}

function areStringArraysEqual(left: string[], right: string[]) {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
}

function getChangedFields(
  product: ProductDocument,
  input: ProductUpdateInput
): string[] {
  const changedFields: string[] = [];
  const currentPrimaryImageId = getCurrentPrimaryImageId(product.images ?? []);

  if (product.name !== input.name) {
    changedFields.push("name");
  }

  if (product.price !== input.price) {
    changedFields.push("price");
  }

  if (product.categoryId !== input.categoryId) {
    changedFields.push("categoryId");
  }

  if (product.status !== input.status) {
    changedFields.push("status");
  }

  if ((product.isCustomOrder ?? false) !== (input.isCustomOrder ?? false)) {
    changedFields.push("isCustomOrder");
  }

  if ((product.isLimitedStock ?? false) !== (input.isLimitedStock ?? false)) {
    changedFields.push("isLimitedStock");
  }

  if (product.description !== input.description) {
    changedFields.push("description");
  }

  if ((product.soldCustomerId ?? null) !== input.soldCustomerId) {
    changedFields.push("soldCustomerId");
  }

  if (!areStringArraysEqual(product.tagIds, input.tagIds)) {
    changedFields.push("tagIds");
  }

  if (currentPrimaryImageId !== input.primaryImageId) {
    changedFields.push("primaryImageId");
  }

  return changedFields;
}

export async function updateProduct(
  productId: string,
  input: unknown,
  options: UpdateProductOptions = {}
): Promise<ProductUpdateResult> {
  const parsedInput = productUpdateInputSchema.safeParse(input);

  if (!parsedInput.success) {
    throw createValidationError(toValidationErrorDetails(parsedInput.error));
  }

  const db = options.db ?? getFirestoreDb();
  const now = options.now ?? FirestoreTimestamp.now;
  const productReference = db.collection("products").doc(productId);
  const tagIds = parsedInput.data.tagIds;

  return db.runTransaction(async (transaction) => {
    const typedTransaction = transaction as unknown as FirestoreTransactionLike;
    const productSnapshot = await typedTransaction.get(productReference);

    if (!productSnapshot.exists) {
      throw createApiError({
        statusCode: 404,
        code: "PRODUCT_NOT_FOUND",
        message: "対象の商品が見つかりません。"
      });
    }

    const productData = productSnapshot.data() as ProductDocument;
    const product = {
      ...productData,
      status: normalizeProductStatus(productData.status) as ProductStatus
    };

    if (product.isDeleted) {
      throw createApiError({
        statusCode: 404,
        code: "PRODUCT_DELETED",
        message: "対象の商品はすでに利用できません。"
      });
    }

    const categoryReference = db
      .collection("categories")
      .doc(parsedInput.data.categoryId);
    const uniqueTagReferences = [...new Set(tagIds)].map((tagId) =>
      db.collection("tags").doc(tagId)
    );

    await assertDocumentExists(
      typedTransaction,
      categoryReference,
      {
        code: "CATEGORY_NOT_FOUND",
        field: "categoryId",
        message: "指定したカテゴリが見つかりません。"
      }
    );

    for (const tagReference of uniqueTagReferences) {
      await assertDocumentExists(
        typedTransaction,
        tagReference,
        {
          code: "TAG_NOT_FOUND",
          field: "tagIds",
          message: "指定したタグが見つかりません。"
        }
      );
    }

    const currentImages = product.images ?? [];
    const updatedImages = normalizeImages(
      currentImages,
      parsedInput.data.primaryImageId
    );
    const changedFields = getChangedFields(product, parsedInput.data);
    const updatedAt = now();

    // Sale fields are owned here: soldAt is stable while sold, and customer snapshots exist only for sold products.
    const soldAt =
      parsedInput.data.status === "sold" ? product.soldAt ?? updatedAt : null;
    const soldCustomerId =
      parsedInput.data.status === "sold" ? parsedInput.data.soldCustomerId : null;
    const soldCustomerNameSnapshot =
      parsedInput.data.status === "sold" && soldCustomerId
        ? await resolveSoldCustomerNameSnapshot(
            typedTransaction,
            db,
            soldCustomerId,
            product
          )
        : null;

    typedTransaction.set(productReference, {
      ...product,
      categoryId: parsedInput.data.categoryId,
      description: parsedInput.data.description,
      images: updatedImages,
      isCustomOrder: parsedInput.data.isCustomOrder ?? false,
      isLimitedStock: parsedInput.data.isLimitedStock ?? false,
      name: parsedInput.data.name,
      price: parsedInput.data.price,
      soldAt,
      soldCustomerId,
      soldCustomerNameSnapshot,
      status: parsedInput.data.status,
      tagIds,
      updatedAt
    });

    return {
      changedFields,
      productId: product.productId,
      updatedAt: updatedAt.toDate().toISOString()
    };
  });
}
