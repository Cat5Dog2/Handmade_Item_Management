import { vi } from "vitest";
import {
  createDocumentSnapshot,
  createTimestamp
} from "../test/firestore-test-helpers";
import { bulkUpdateProductStatus } from "./bulk-update-product-status";

interface ProductSeed {
  isDeleted?: boolean;
  soldAt?: unknown;
  soldCustomerId?: string | null;
  soldCustomerNameSnapshot?: string | null;
  status: string;
}

function createTestDb(productSeeds: Record<string, ProductSeed>) {
  const references = new Map<string, { path: string; productId: string }>();

  for (const productId of Object.keys(productSeeds)) {
    references.set(productId, {
      path: `products/${productId}`,
      productId
    });
  }

  const updateMock = vi.fn();
  const transaction = {
    getAll: vi.fn(async (...references: unknown[]) =>
      references.map((reference) => {
        const productId = (reference as { productId: string }).productId;
        const seed = productSeeds[productId];

        if (!seed) {
          return createDocumentSnapshot(undefined, false);
        }

        return createDocumentSnapshot({
          isDeleted: seed.isDeleted ?? false,
          productId,
          soldAt: seed.soldAt ?? null,
          soldCustomerId: seed.soldCustomerId ?? null,
          soldCustomerNameSnapshot: seed.soldCustomerNameSnapshot ?? null,
          status: seed.status,
          updatedAt: createTimestamp("2026-04-18T08:00:00.000Z")
        });
      })
    ),
    update: updateMock
  };
  const db = {
    collection: vi.fn((collectionName: string) => {
      if (collectionName !== "products") {
        throw new Error(`Unexpected collection ${collectionName}`);
      }

      return {
        doc: vi.fn(
          (productId: string) =>
            references.get(productId) ?? { path: `products/${productId}`, productId }
        )
      };
    }),
    runTransaction: vi.fn(async (callback: (transaction: unknown) => unknown) =>
      callback(transaction)
    )
  };

  return { db, updateMock };
}

describe("bulkUpdateProductStatus", () => {
  it("updates statuses and skips products already in the target status", async () => {
    const now = createTimestamp("2026-04-18T10:00:00.000Z");
    const { db, updateMock } = createTestDb({
      "HM-000001": { status: "completed" },
      "HM-000002": { status: "marche" }
    });

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: ["HM-000001", "HM-000002"],
          status: "marche"
        },
        {
          db: db as never,
          now: () => now as never
        }
      )
    ).resolves.toEqual({
      status: "marche",
      updatedProductIds: ["HM-000001"],
      skippedProductIds: ["HM-000002"],
      updatedAt: "2026-04-18T10:00:00.000Z"
    });

    expect(updateMock).toHaveBeenCalledTimes(1);

    const [reference, payload] = updateMock.mock.calls[0];

    expect((reference as { productId: string }).productId).toBe("HM-000001");
    // 書き込みは販売項目・ステータス・更新日時の変更フィールドのみとする
    expect(payload).toEqual({
      soldAt: null,
      soldCustomerId: null,
      soldCustomerNameSnapshot: null,
      status: "marche",
      updatedAt: now
    });
  });

  it("updates more than one hundred products in a single call", async () => {
    const now = createTimestamp("2026-04-18T12:00:00.000Z");
    const productIds = Array.from(
      { length: 150 },
      (_, index) => `HM-${String(index + 1).padStart(6, "0")}`
    );
    const { db, updateMock } = createTestDb(
      Object.fromEntries(
        productIds.map((productId) => [productId, { status: "marche" }])
      )
    );

    await expect(
      bulkUpdateProductStatus(
        {
          productIds,
          status: "inStock"
        },
        {
          db: db as never,
          now: () => now as never
        }
      )
    ).resolves.toMatchObject({
      skippedProductIds: [],
      status: "inStock",
      updatedProductIds: productIds
    });

    expect(updateMock).toHaveBeenCalledTimes(150);
  });

  it("sets soldAt only when moving to sold without an existing soldAt", async () => {
    const now = createTimestamp("2026-04-18T10:30:00.000Z");
    const { db, updateMock } = createTestDb({
      "HM-000003": { status: "inStock" }
    });

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: ["HM-000003"],
          status: "sold"
        },
        {
          db: db as never,
          now: () => now as never
        }
      )
    ).resolves.toMatchObject({
      updatedProductIds: ["HM-000003"]
    });

    const [, payload] = updateMock.mock.calls[0];

    expect(payload.soldAt).toBe(now);
    expect(payload.soldCustomerId).toBeNull();
    expect(payload.soldCustomerNameSnapshot).toBeNull();
    expect(payload.status).toBe("sold");
  });

  it("clears sale fields when moving sold products back to another status", async () => {
    const now = createTimestamp("2026-04-18T11:00:00.000Z");
    const soldAt = createTimestamp("2026-04-17T09:00:00.000Z");
    const { db, updateMock } = createTestDb({
      "HM-000004": {
        soldAt,
        soldCustomerId: "cus_000001",
        soldCustomerNameSnapshot: "山田 花子",
        status: "sold"
      }
    });

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: ["HM-000004"],
          status: "inStock"
        },
        {
          db: db as never,
          now: () => now as never
        }
      )
    ).resolves.toMatchObject({
      updatedProductIds: ["HM-000004"]
    });

    const [, payload] = updateMock.mock.calls[0];

    expect(payload.soldAt).toBeNull();
    expect(payload.soldCustomerId).toBeNull();
    expect(payload.soldCustomerNameSnapshot).toBeNull();
    expect(payload.status).toBe("inStock");
  });

  it("normalizes legacy statuses before comparing with the target", async () => {
    const now = createTimestamp("2026-04-18T11:30:00.000Z");
    const { db, updateMock } = createTestDb({
      "HM-000005": { status: "onDisplay" }
    });

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: ["HM-000005"],
          status: "consignmentSale"
        },
        {
          db: db as never,
          now: () => now as never
        }
      )
    ).resolves.toMatchObject({
      skippedProductIds: ["HM-000005"],
      updatedProductIds: []
    });

    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects when a product does not exist and writes nothing", async () => {
    const { db, updateMock } = createTestDb({
      "HM-000006": { status: "completed" }
    });

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: ["HM-000006", "HM-999999"],
          status: "marche"
        },
        {
          db: db as never
        }
      )
    ).rejects.toMatchObject({
      code: "PRODUCT_NOT_FOUND",
      statusCode: 404
    });

    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects when a product is logically deleted", async () => {
    const { db, updateMock } = createTestDb({
      "HM-000007": { isDeleted: true, status: "completed" }
    });

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: ["HM-000007"],
          status: "marche"
        },
        {
          db: db as never
        }
      )
    ).rejects.toMatchObject({
      code: "PRODUCT_DELETED",
      statusCode: 404
    });

    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects invalid input with VALIDATION_ERROR", async () => {
    const { db } = createTestDb({});

    await expect(
      bulkUpdateProductStatus(
        {
          productIds: [],
          status: "marche"
        },
        {
          db: db as never
        }
      )
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400
    });
  });
});
