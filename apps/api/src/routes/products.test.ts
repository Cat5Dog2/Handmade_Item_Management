import request from "supertest";
import { vi } from "vitest";
import { createApp } from "../app";
import { createRequireAuth } from "../middlewares/auth";

const listProductsMock = vi.hoisted(() => vi.fn());
const createProductMock = vi.hoisted(() => vi.fn());
const createProductTaskMock = vi.hoisted(() => vi.fn());
const createProductImageMock = vi.hoisted(() => vi.fn());
const deleteProductImageMock = vi.hoisted(() => vi.fn());
const replaceProductImageMock = vi.hoisted(() => vi.fn());
const getProductMock = vi.hoisted(() => vi.fn());
const listProductTasksMock = vi.hoisted(() => vi.fn());
const updateProductMock = vi.hoisted(() => vi.fn());
const deleteProductMock = vi.hoisted(() => vi.fn());
const bulkUpdateProductStatusMock = vi.hoisted(() => vi.fn());
const writeOperationLogMock = vi.hoisted(() => vi.fn());

vi.mock("../products/list-products", () => ({
  listProducts: listProductsMock
}));

vi.mock("../products/create-product", () => ({
  createProduct: createProductMock
}));

vi.mock("../tasks/create-product-task", () => ({
  createProductTask: createProductTaskMock
}));

vi.mock("../products/create-product-image", () => ({
  createProductImage: createProductImageMock
}));

vi.mock("../products/delete-product-image", () => ({
  deleteProductImage: deleteProductImageMock
}));

vi.mock("../products/replace-product-image", () => ({
  replaceProductImage: replaceProductImageMock
}));

vi.mock("../products/get-product", () => ({
  getProduct: getProductMock
}));

vi.mock("../tasks/list-product-tasks", () => ({
  listProductTasks: listProductTasksMock
}));

vi.mock("../products/update-product", () => ({
  updateProduct: updateProductMock
}));

vi.mock("../products/delete-product", () => ({
  deleteProduct: deleteProductMock
}));

vi.mock("../products/bulk-update-product-status", () => ({
  bulkUpdateProductStatus: bulkUpdateProductStatusMock
}));

vi.mock("../operation-logs/write-operation-log", () => ({
  writeOperationLog: writeOperationLogMock
}));

function createTestApp({
  ownerEmail = "owner@example.com",
  verifyIdToken
}: {
  ownerEmail?: string;
  verifyIdToken?: (idToken: string) => Promise<{ uid: string; email?: string }>;
} = {}) {
  return createApp({
    logger: {
      info: vi.fn(),
      error: vi.fn()
    },
    requireAuthMiddleware: createRequireAuth({
      ownerEmail,
      verifyIdToken
    })
  });
}

describe("products routes", () => {
  beforeEach(() => {
    listProductsMock.mockReset();
    createProductMock.mockReset();
    createProductTaskMock.mockReset();
    createProductImageMock.mockReset();
    deleteProductImageMock.mockReset();
    replaceProductImageMock.mockReset();
    getProductMock.mockReset();
    listProductTasksMock.mockReset();
    updateProductMock.mockReset();
    deleteProductMock.mockReset();
    bulkUpdateProductStatusMock.mockReset();
    writeOperationLogMock.mockReset();
  });

  it("returns AUTH_REQUIRED for unauthenticated product list requests", async () => {
    const response = await request(createTestApp()).get("/api/products");

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(listProductsMock).not.toHaveBeenCalled();
  });

  it("returns the product list envelope for authenticated requests", async () => {
    listProductsMock.mockResolvedValue({
      data: {
        items: [
          {
            categoryName: "Accessories",
            name: "Plain Pin",
            productId: "HM-000001",
            status: "consignmentSale",
            thumbnailUrl: "https://example.com/thumb.webp",
            updatedAt: "2026-04-17T12:00:00.000Z"
          }
        ]
      },
      meta: {
        hasNext: false,
        page: 2,
        pageSize: 1,
        totalCount: 1
      }
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .get("/api/products?page=2&pageSize=1")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        items: [
          {
            categoryName: "Accessories",
            name: "Plain Pin",
            productId: "HM-000001",
            status: "consignmentSale",
            thumbnailUrl: "https://example.com/thumb.webp",
            updatedAt: "2026-04-17T12:00:00.000Z"
          }
        ]
      },
      meta: {
        hasNext: false,
        page: 2,
        pageSize: 1,
        totalCount: 1
      }
    });
    expect(listProductsMock).toHaveBeenCalledWith({
      page: "2",
      pageSize: "1"
    });
  });

  it("returns AUTH_REQUIRED for unauthenticated product detail requests", async () => {
    const response = await request(createTestApp()).get(
      "/api/products/HM-000001"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(getProductMock).not.toHaveBeenCalled();
  });

  it("returns the product detail envelope for authenticated requests", async () => {
    getProductMock.mockResolvedValue({
      images: [],
      product: {
        categoryId: "cat-a",
        categoryName: "Accessories",
        createdAt: "2026-04-18T09:00:00.000Z",
        description: "Handmade pin",
        name: "Fancy Pin",
        price: 2800,
        productId: "HM-000001",
        soldAt: null,
        soldCustomerId: null,
        soldCustomerNameSnapshot: null,
        status: "consignmentSale",
        tagIds: ["tag-a"],
        tagNames: ["Spring"],
        updatedAt: "2026-04-18T09:00:00.000Z"
      },
      qrCodeValue: "HM-000001",
      tasksSummary: {
        completedCount: 1,
        openCount: 2
      }
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .get("/api/products/HM-000001")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        images: [],
        product: {
          categoryId: "cat-a",
          categoryName: "Accessories",
          createdAt: "2026-04-18T09:00:00.000Z",
          description: "Handmade pin",
          name: "Fancy Pin",
          price: 2800,
          productId: "HM-000001",
          soldAt: null,
          soldCustomerId: null,
          soldCustomerNameSnapshot: null,
          status: "consignmentSale",
          tagIds: ["tag-a"],
          tagNames: ["Spring"],
          updatedAt: "2026-04-18T09:00:00.000Z"
        },
        qrCodeValue: "HM-000001",
        tasksSummary: {
          completedCount: 1,
          openCount: 2
        }
      }
    });
    expect(getProductMock).toHaveBeenCalledWith("HM-000001");
  });

  it("returns AUTH_REQUIRED for unauthenticated product image create requests", async () => {
    const response = await request(createTestApp()).post(
      "/api/products/HM-000001/images"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(createProductImageMock).not.toHaveBeenCalled();
  });

  it("returns the product image create envelope for authenticated requests", async () => {
    createProductImageMock.mockResolvedValue({
      imageId: "img_abcdef123456",
      isPrimary: false,
      updatedAt: "2026-04-18T09:15:00.000Z"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .post("/api/products/HM-000001/images")
      .set("Authorization", "Bearer valid-token")
      .attach("file", Buffer.from("sample-image"), {
        filename: "sample.png",
        contentType: "image/png"
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      data: {
        imageId: "img_abcdef123456",
        isPrimary: false,
        updatedAt: "2026-04-18T09:15:00.000Z"
      }
    });
    expect(createProductImageMock).toHaveBeenCalledWith(
      "HM-000001",
      expect.objectContaining({
        fieldname: "file",
        mimetype: "image/png"
      })
    );
  });

  it("returns AUTH_REQUIRED for unauthenticated product image replace requests", async () => {
    const response = await request(createTestApp()).put(
      "/api/products/HM-000001/images/img_abcdef123456"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(replaceProductImageMock).not.toHaveBeenCalled();
  });

  it("returns the product image replace envelope for authenticated requests", async () => {
    replaceProductImageMock.mockResolvedValue({
      imageId: "img_abcdef123456",
      updatedAt: "2026-04-18T09:20:00.000Z"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .put("/api/products/HM-000001/images/img_abcdef123456")
      .set("Authorization", "Bearer valid-token")
      .attach("file", Buffer.from("sample-image"), {
        filename: "sample.png",
        contentType: "image/png"
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        imageId: "img_abcdef123456",
        updatedAt: "2026-04-18T09:20:00.000Z"
      }
    });
    expect(replaceProductImageMock).toHaveBeenCalledWith(
      "HM-000001",
      "img_abcdef123456",
      expect.objectContaining({
        fieldname: "file",
        mimetype: "image/png"
      })
    );
  });

  it("returns AUTH_REQUIRED for unauthenticated product image delete requests", async () => {
    const response = await request(createTestApp()).delete(
      "/api/products/HM-000001/images/img_abcdef123456"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(deleteProductImageMock).not.toHaveBeenCalled();
  });

  it("returns the product image delete envelope for authenticated requests", async () => {
    deleteProductImageMock.mockResolvedValue({
      imageId: "img_abcdef123456",
      updatedAt: "2026-04-18T09:25:00.000Z"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .delete("/api/products/HM-000001/images/img_abcdef123456")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        imageId: "img_abcdef123456",
        updatedAt: "2026-04-18T09:25:00.000Z"
      }
    });
    expect(deleteProductImageMock).toHaveBeenCalledWith(
      "HM-000001",
      "img_abcdef123456"
    );
  });

  it("returns AUTH_REQUIRED for unauthenticated product task list requests", async () => {
    const response = await request(createTestApp()).get(
      "/api/products/HM-000001/tasks"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(listProductTasksMock).not.toHaveBeenCalled();
  });

  it("returns the product task list envelope for authenticated requests", async () => {
    listProductTasksMock.mockResolvedValue({
      items: [
        {
          completedAt: null,
          content: "Prepare the label",
          dueDate: "2026-04-22",
          isCompleted: false,
          memo: "",
          name: "Label",
          taskId: "task_001",
          updatedAt: "2026-04-18T10:00:00.000Z"
        }
      ]
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .get("/api/products/HM-000001/tasks?showCompleted=true")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        items: [
          {
            completedAt: null,
            content: "Prepare the label",
            dueDate: "2026-04-22",
            isCompleted: false,
            memo: "",
            name: "Label",
            taskId: "task_001",
            updatedAt: "2026-04-18T10:00:00.000Z"
          }
        ]
      }
    });
    expect(listProductTasksMock).toHaveBeenCalledWith("HM-000001", {
      showCompleted: "true"
    });
  });

  it("returns AUTH_REQUIRED for unauthenticated product task create requests", async () => {
    const response = await request(createTestApp()).post(
      "/api/products/HM-000001/tasks"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(createProductTaskMock).not.toHaveBeenCalled();
  });

  it("returns the product task create envelope for authenticated requests", async () => {
    createProductTaskMock.mockResolvedValue({
      taskId: "task_001",
      updatedAt: "2026-04-25T09:00:00.000Z"
    });

    const requestBody = {
      content: "Prepare display",
      dueDate: "2026-04-30",
      memo: "Bring labels",
      name: "Display setup"
    };
    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .post("/api/products/HM-000001/tasks")
      .set("Authorization", "Bearer valid-token")
      .send(requestBody);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      data: {
        taskId: "task_001",
        updatedAt: "2026-04-25T09:00:00.000Z"
      }
    });
    expect(createProductTaskMock).toHaveBeenCalledWith(
      "HM-000001",
      requestBody
    );
  });

  it("returns AUTH_REQUIRED for unauthenticated product update requests", async () => {
    const response = await request(createTestApp()).put(
      "/api/products/HM-000001"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(updateProductMock).not.toHaveBeenCalled();
  });

  it("returns the product update envelope for authenticated requests", async () => {
    updateProductMock.mockResolvedValue({
      changedFields: ["name", "price", "categoryId", "status", "description", "tagIds"],
      productId: "HM-000001",
      updatedAt: "2026-04-18T10:00:00.000Z"
    });
    writeOperationLogMock.mockResolvedValue({
      logId: "log-update-001"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .put("/api/products/HM-000001")
      .set("Authorization", "Bearer valid-token")
      .send({
        categoryId: "cat-a",
        description: "Updated pin",
        name: "Fancy Pin",
        price: 3000,
        primaryImageId: null,
        soldCustomerId: null,
        status: "consignmentSale",
        tagIds: ["tag-a"]
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        productId: "HM-000001",
        updatedAt: "2026-04-18T10:00:00.000Z"
      }
    });
    expect(updateProductMock).toHaveBeenCalledWith("HM-000001", {
      categoryId: "cat-a",
      description: "Updated pin",
      name: "Fancy Pin",
      price: 3000,
      primaryImageId: null,
      soldCustomerId: null,
      status: "consignmentSale",
      tagIds: ["tag-a"]
    });
    expect(writeOperationLogMock).toHaveBeenCalledWith({
      eventType: "PRODUCT_UPDATED",
      targetId: "HM-000001",
      summary: "商品を更新しました",
      actorUid: "uid-1",
      detail: {
        changedFields: [
          "name",
          "price",
          "categoryId",
          "status",
          "description",
          "tagIds"
        ]
      }
    });
  });

  it("returns AUTH_REQUIRED for unauthenticated bulk status update requests", async () => {
    const response = await request(createTestApp())
      .patch("/api/products/status")
      .send({
        productIds: ["HM-000001"],
        status: "marche"
      });

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(bulkUpdateProductStatusMock).not.toHaveBeenCalled();
  });

  it("returns the bulk status update envelope and records an operation log", async () => {
    bulkUpdateProductStatusMock.mockResolvedValue({
      status: "marche",
      updatedProductIds: ["HM-000001"],
      skippedProductIds: ["HM-000002"],
      updatedAt: "2026-04-18T10:00:00.000Z"
    });
    writeOperationLogMock.mockResolvedValue({
      logId: "log-bulk-status-001"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .patch("/api/products/status")
      .set("Authorization", "Bearer valid-token")
      .send({
        productIds: ["HM-000001", "HM-000002"],
        status: "marche"
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        status: "marche",
        updatedProductIds: ["HM-000001"],
        skippedProductIds: ["HM-000002"],
        updatedAt: "2026-04-18T10:00:00.000Z"
      }
    });
    expect(bulkUpdateProductStatusMock).toHaveBeenCalledWith({
      productIds: ["HM-000001", "HM-000002"],
      status: "marche"
    });
    expect(writeOperationLogMock).toHaveBeenCalledWith({
      eventType: "PRODUCT_STATUS_BULK_UPDATED",
      targetId: null,
      summary: "商品ステータスを一括更新しました",
      actorUid: "uid-1",
      detail: {
        status: "marche",
        updatedProductIds: ["HM-000001"],
        skippedProductIds: ["HM-000002"]
      }
    });
  });

  it("keeps product update responses successful when operation log writing fails", async () => {
    updateProductMock.mockResolvedValue({
      changedFields: ["name"],
      productId: "HM-000001",
      updatedAt: "2026-04-18T10:00:00.000Z"
    });
    writeOperationLogMock.mockRejectedValue(new Error("log write failed"));

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .put("/api/products/HM-000001")
      .set("Authorization", "Bearer valid-token")
      .send({
        categoryId: "cat-a",
        description: "Updated pin",
        name: "Fancy Pin",
        price: 3000,
        primaryImageId: null,
        soldCustomerId: null,
        status: "consignmentSale",
        tagIds: ["tag-a"]
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        productId: "HM-000001",
        updatedAt: "2026-04-18T10:00:00.000Z"
      }
    });
  });

  it("returns AUTH_REQUIRED for unauthenticated product delete requests", async () => {
    const response = await request(createTestApp()).delete(
      "/api/products/HM-000001"
    );

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(deleteProductMock).not.toHaveBeenCalled();
  });

  it("returns the product delete envelope for authenticated requests", async () => {
    deleteProductMock.mockResolvedValue({
      deletedAt: "2026-04-18T11:00:00.000Z",
      productId: "HM-000001"
    });
    writeOperationLogMock.mockResolvedValue({
      logId: "log-delete-001"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .delete("/api/products/HM-000001")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: {
        deletedAt: "2026-04-18T11:00:00.000Z",
        productId: "HM-000001"
      }
    });
    expect(deleteProductMock).toHaveBeenCalledWith("HM-000001");
    expect(writeOperationLogMock).toHaveBeenCalledWith({
      eventType: "PRODUCT_DELETED",
      targetId: "HM-000001",
      summary: "商品を論理削除しました",
      actorUid: "uid-1"
    });
  });

  it("returns AUTH_REQUIRED for unauthenticated product create requests", async () => {
    const response = await request(createTestApp()).post("/api/products");

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: "AUTH_REQUIRED"
    });
    expect(createProductMock).not.toHaveBeenCalled();
  });

  it("returns the product create envelope for authenticated requests", async () => {
    createProductMock.mockResolvedValue({
      createdAt: "2026-04-18T09:00:00.000Z",
      productId: "HM-000001",
      updatedAt: "2026-04-18T09:00:00.000Z"
    });

    const response = await request(
      createTestApp({
        verifyIdToken: async () => ({
          uid: "uid-1",
          email: "owner@example.com"
        })
      })
    )
      .post("/api/products")
      .set("Authorization", "Bearer valid-token")
      .send({
        categoryId: "cat-a",
        name: "Fancy Pin",
        price: 2800,
        status: "completed"
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      data: {
        createdAt: "2026-04-18T09:00:00.000Z",
        productId: "HM-000001",
        updatedAt: "2026-04-18T09:00:00.000Z"
      }
    });
    expect(createProductMock).toHaveBeenCalledWith({
      categoryId: "cat-a",
      name: "Fancy Pin",
      price: 2800,
      status: "completed"
    });
  });
});
