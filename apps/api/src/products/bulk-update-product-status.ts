import type {
  ProductBulkStatusUpdateData,
  ProductBulkStatusUpdateInput,
  ProductStatus
} from "@handmade/shared";
import {
  normalizeProductStatus,
  productBulkStatusUpdateInputSchema
} from "@handmade/shared";
import type { Firestore, Timestamp } from "firebase-admin/firestore";
import { Timestamp as FirestoreTimestamp } from "firebase-admin/firestore";
import type { ZodError } from "zod";
import { createApiError, createValidationError } from "../errors/api-errors";
import { getFirestoreDb } from "../firebase/firebase-admin";
import type { SnapshotLike } from "../guards/firestore-business-guards";

interface ProductDocument {
  isDeleted: boolean;
  productId: string;
  soldAt: Timestamp | null;
  soldCustomerId?: string | null;
  soldCustomerNameSnapshot?: string | null;
  status: ProductStatus;
  updatedAt: Timestamp;
}

interface FirestoreTransactionLike {
  getAll(...references: unknown[]): Promise<Array<SnapshotLike<unknown>>>;
  update(reference: unknown, data: unknown): void;
}

interface BulkUpdateProductStatusOptions {
  db?: Firestore;
  now?: () => Timestamp;
}

function toValidationErrorDetails(
  error: ZodError<ProductBulkStatusUpdateInput>
) {
  return error.issues.map((issue) => ({
    field: typeof issue.path[0] === "string" ? issue.path[0] : "requestBody",
    message: issue.message
  }));
}

export async function bulkUpdateProductStatus(
  input: unknown,
  options: BulkUpdateProductStatusOptions = {}
): Promise<ProductBulkStatusUpdateData> {
  const parsedInput = productBulkStatusUpdateInputSchema.safeParse(input);

  if (!parsedInput.success) {
    throw createValidationError(toValidationErrorDetails(parsedInput.error));
  }

  const db = options.db ?? getFirestoreDb();
  const now = options.now ?? FirestoreTimestamp.now;
  const targetStatus = parsedInput.data.status;
  const productReferences = parsedInput.data.productIds.map((productId) =>
    db.collection("products").doc(productId)
  );

  return db.runTransaction(async (transaction) => {
    const typedTransaction = transaction as unknown as FirestoreTransactionLike;
    const targets: Array<{ product: ProductDocument; reference: unknown }> = [];
    // 大量選択でも読み込みが逐次にならないよう、対象商品は一括で読み取る
    const productSnapshots = await typedTransaction.getAll(
      ...productReferences
    );

    for (const [index, productSnapshot] of productSnapshots.entries()) {
      const reference = productReferences[index];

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

      targets.push({ product, reference });
    }

    const updatedAt = now();
    const updatedProductIds: string[] = [];
    const skippedProductIds: string[] = [];

    for (const { product, reference } of targets) {
      // 変更先と同じステータスの商品は書き込まず、updatedAt も維持する
      if (product.status === targetStatus) {
        skippedProductIds.push(product.productId);
        continue;
      }

      // 販売項目は単品更新と同じルール。ただし一括更新では顧客の新規紐付けは行わない
      const isTargetSold = targetStatus === "sold";
      const soldAt = isTargetSold ? product.soldAt ?? updatedAt : null;
      const soldCustomerId = isTargetSold
        ? product.soldCustomerId ?? null
        : null;
      const soldCustomerNameSnapshot = isTargetSold
        ? product.soldCustomerNameSnapshot ?? null
        : null;

      // トランザクションの10MiBリクエスト上限に収めるため、書き込みは変更フィールドのみに絞る
      typedTransaction.update(reference, {
        soldAt,
        soldCustomerId,
        soldCustomerNameSnapshot,
        status: targetStatus,
        updatedAt
      });

      updatedProductIds.push(product.productId);
    }

    return {
      status: targetStatus,
      updatedProductIds,
      skippedProductIds,
      updatedAt: updatedAt.toDate().toISOString()
    };
  });
}
