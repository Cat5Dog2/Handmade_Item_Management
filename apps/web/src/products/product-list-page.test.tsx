import { QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { useLocation, MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { API_PATHS } from "@handmade/shared";
import { createAppQueryClient } from "../api/query-client";
import { ProductListPage } from "./product-list-page";

const apiClientMock = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn()
}));

const qrCodeMock = vi.hoisted(() => ({
  toString: vi.fn()
}));

vi.mock("../api/api-client-context", () => ({
  useApiClient: () => apiClientMock
}));

vi.mock("qrcode", () => ({
  toString: qrCodeMock.toString
}));

const categoriesResponse = {
  data: {
    items: [
      {
        categoryId: "cat-1",
        isInUse: false,
        name: "アクセサリー",
        sortOrder: 1,
        updatedAt: "2026-04-18T00:00:00Z",
        usedProductCount: 0
      }
    ]
  }
};

const tagsResponse = {
  data: {
    items: [
      {
        isInUse: false,
        name: "春",
        tagId: "tag-1",
        updatedAt: "2026-04-18T00:00:00Z",
        usedProductCount: 0
      }
    ]
  }
};

const displayProduct = {
  categoryName: "アクセサリー",
  isCustomOrder: true,
  isLimitedStock: true,
  name: "Blue Ribbon",
  productId: "HM-000001",
  status: "consignmentSale" as const,
  thumbnailUrl: "https://example.com/thumb-1.webp",
  updatedAt: "2026-04-18T00:00:00Z"
};

const soldProduct = {
  categoryName: "アクセサリー",
  isCustomOrder: false,
  isLimitedStock: false,
  name: "Sold Ribbon",
  productId: "HM-000002",
  status: "sold" as const,
  thumbnailUrl: null,
  updatedAt: "2026-04-17T00:00:00Z"
};

const bulkPrintProducts = Array.from({ length: 31 }, (_, index) => {
  const productNumber = index + 1;
  const productId = `HM-${String(productNumber).padStart(6, "0")}`;

  return {
    categoryName: "アクセサリー",
    isCustomOrder: false,
    isLimitedStock: false,
    name: `Bulk Product ${String(productNumber).padStart(2, "0")}`,
    productId,
    status: "inStock" as const,
    thumbnailUrl: null,
    updatedAt: "2026-04-18T00:00:00Z"
  };
});

const bulkAllProducts = Array.from({ length: 250 }, (_, index) => {
  const productNumber = index + 1;
  const productId = `HM-${String(productNumber + 100).padStart(6, "0")}`;

  return {
    categoryName: "アクセサリー",
    isCustomOrder: false,
    isLimitedStock: false,
    name: `All Product ${String(productNumber).padStart(3, "0")}`,
    productId,
    status: "inStock" as const,
    thumbnailUrl: null,
    updatedAt: "2026-04-18T00:00:00Z"
  };
});

function createHugeProducts(prefix: string, idOffset: number) {
  return Array.from({ length: 600 }, (_, index) => {
    const productNumber = index + 1;

    return {
      categoryName: "アクセサリー",
      isCustomOrder: false,
      isLimitedStock: false,
      name: `Huge ${prefix} ${String(productNumber).padStart(3, "0")}`,
      productId: `HM-${String(productNumber + idOffset).padStart(6, "0")}`,
      status: "inStock" as const,
      thumbnailUrl: null,
      updatedAt: "2026-04-18T00:00:00Z"
    };
  });
}

const hugeProductsA = createHugeProducts("A", 1000);
const hugeProductsB = createHugeProducts("B", 2000);

let productsMode: "success" | "error" = "success";
let printMock: ReturnType<typeof vi.fn>;
let resolveDelayedProducts: ((value: unknown) => void) | null;
let scrollToMock: ReturnType<typeof vi.fn>;

function createDomRect(top: number, height: number) {
  return {
    bottom: top + height,
    height,
    left: 0,
    right: 390,
    top,
    width: 390,
    x: 0,
    y: top,
    toJSON: () => ({})
  } as DOMRect;
}

function LocationProbe() {
  const location = useLocation();

  return <div data-testid="location-probe">{location.search}</div>;
}

function renderProductList(
  initialEntry: string | { pathname: string; state: unknown } = "/products"
) {
  const queryClient = createAppQueryClient();

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        future={{
          v7_relativeSplatPath: true,
          v7_startTransition: true
        }}
        initialEntries={[initialEntry]}
      >
        <LocationProbe />
        <ProductListPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function getLatestProductCall() {
  const productCalls = apiClientMock.get.mock.calls.filter(
    ([path]) => path === API_PATHS.products
  );

  return productCalls[productCalls.length - 1];
}

async function ensureProductFiltersOpen() {
  if (screen.queryByRole("button", { name: "検索条件を閉じる" })) {
    return;
  }

  fireEvent.click(
    await screen.findByRole(
      "button",
      { name: "検索条件を開く" },
      {
        timeout: 8000
      }
    )
  );
}

describe("ProductListPage", () => {
  beforeEach(() => {
    productsMode = "success";
    apiClientMock.get.mockReset();
    apiClientMock.patch.mockReset();
    qrCodeMock.toString.mockReset();
    qrCodeMock.toString.mockResolvedValue('<svg viewBox="0 0 10 10"></svg>');
    printMock = vi.fn();
    resolveDelayedProducts = null;
    scrollToMock = vi.fn();
    document
      .querySelectorAll(".app-header")
      .forEach((element) => element.remove());
    Object.defineProperty(window, "print", {
      configurable: true,
      value: printMock
    });
    Object.defineProperty(window, "scrollTo", {
      configurable: true,
      value: scrollToMock
    });
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 240
    });
    Object.defineProperty(
      window.HTMLElement.prototype,
      "getBoundingClientRect",
      {
        configurable: true,
        value(this: HTMLElement) {
          if (this.classList.contains("app-header")) {
            return createDomRect(0, 80);
          }

          if (this.classList.contains("product-list-print-toolbar")) {
            return createDomRect(580, 120);
          }

          return createDomRect(0, 0);
        }
      }
    );
    apiClientMock.get.mockImplementation(
      async (path: string, options?: { query?: Record<string, unknown> }) => {
        if (path === API_PATHS.categories) {
          return categoriesResponse;
        }

        if (path === API_PATHS.tags) {
          return tagsResponse;
        }

        if (path === API_PATHS.products) {
          if (productsMode === "error") {
            throw new Error("boom");
          }

          const page = Number(options?.query?.page ?? 1);
          const pageSize = Number(options?.query?.pageSize ?? 50);
          const keyword = String(options?.query?.keyword ?? "");
          const status = String(options?.query?.status ?? "");

          if (keyword === "delayed") {
            return new Promise((resolve) => {
              resolveDelayedProducts = resolve;
            });
          }

          if (keyword === "no-match") {
            return {
              data: {
                items: []
              },
              meta: {
                hasNext: false,
                page,
                pageSize,
                totalCount: 0
              }
            };
          }

          if (keyword === "bulk") {
            return {
              data: {
                items: bulkPrintProducts
              },
              meta: {
                hasNext: false,
                page,
                pageSize,
                totalCount: bulkPrintProducts.length
              }
            };
          }

          if (keyword === "bulk-all-over-limit") {
            return {
              data: {
                items: bulkAllProducts.slice(0, pageSize)
              },
              meta: {
                hasNext: true,
                page,
                pageSize,
                totalCount: 1200
              }
            };
          }

          if (keyword === "huge-a" || keyword === "huge-b") {
            const source = keyword === "huge-a" ? hugeProductsA : hugeProductsB;
            const startIndex = (page - 1) * pageSize;

            return {
              data: {
                items: source.slice(startIndex, startIndex + pageSize)
              },
              meta: {
                hasNext: startIndex + pageSize < source.length,
                page,
                pageSize,
                totalCount: source.length
              }
            };
          }

          if (keyword === "bulk-all" || keyword === "bulk-all-error") {
            if (keyword === "bulk-all-error" && pageSize === 200 && page === 2) {
              throw new Error("boom");
            }

            const startIndex = (page - 1) * pageSize;

            return {
              data: {
                items: bulkAllProducts.slice(startIndex, startIndex + pageSize)
              },
              meta: {
                hasNext: startIndex + pageSize < bulkAllProducts.length,
                page,
                pageSize,
                totalCount: bulkAllProducts.length
              }
            };
          }

          if (keyword === "bulk-status") {
            return {
              data: {
                items: [displayProduct, soldProduct]
              },
              meta: {
                hasNext: false,
                page,
                pageSize,
                totalCount: 2
              }
            };
          }

          if (page === 2) {
            return {
              data: {
                items: [soldProduct]
              },
              meta: {
                hasNext: false,
                page,
                pageSize,
                totalCount: 2
              }
            };
          }

          if (status === "sold") {
            return {
              data: {
                items: [soldProduct]
              },
              meta: {
                hasNext: false,
                page,
                pageSize,
                totalCount: 1
              }
            };
          }

          return {
            data: {
              items: [displayProduct]
            },
            meta: {
              hasNext: true,
              page,
              pageSize,
              totalCount: 2
            }
          };
        }

        throw new Error(`Unexpected path: ${path}`);
      }
    );
  }, 10000);

  it("renders the current query state and product cards", async () => {
    renderProductList(
      "/products?keyword=blue&status=consignmentSale&customOrder=only&limitedStock=exclude&sortBy=name&sortOrder=asc"
    );

    await screen.findByRole("listitem", undefined, { timeout: 8000 });

    expect(screen.getByLabelText("キーワード")).toHaveValue("blue");
    expect(screen.getByLabelText("ステータス")).toHaveValue("consignmentSale");
    expect(screen.getByLabelText("販売済み")).toHaveValue("true");
    expect(screen.getByLabelText("特注")).toHaveValue("only");
    expect(screen.getByLabelText("在庫限り")).toHaveValue("exclude");

    const productCard = screen.getByRole("listitem");
    expect(productCard).toHaveAttribute("href", "/products/HM-000001");
    expect(screen.getByRole("link", { name: "商品登録" })).toHaveAttribute(
      "href",
      "/products/new"
    );

    const productCall = getLatestProductCall();
    expect(productCall).toBeDefined();
    expect(productCall?.[1]).toEqual(
      expect.objectContaining({
        query: expect.objectContaining({
          keyword: "blue",
          customOrder: "only",
          limitedStock: "exclude",
          sortBy: "name",
          sortOrder: "asc",
          status: "consignmentSale"
        })
      })
    );
  }, 10000);

  it("applies the added sort fields through the filter panel", async () => {
    renderProductList("/products");

    await ensureProductFiltersOpen();

    const sortBySelect = await screen.findByLabelText("並び順", undefined, {
      timeout: 8000
    });

    expect(
      within(sortBySelect)
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["更新日時", "登録日時", "商品名", "価格", "商品ID"]);

    fireEvent.change(sortBySelect, { target: { value: "price" } });
    fireEvent.change(screen.getByLabelText("並び順方向"), {
      target: { value: "asc" }
    });
    fireEvent.click(screen.getByRole("button", { name: "絞り込む" }));

    await waitFor(() => {
      const locationSearch =
        screen.getByTestId("location-probe").textContent ?? "";
      const searchParams = new URLSearchParams(locationSearch);

      expect(searchParams.get("sortBy")).toBe("price");
      expect(searchParams.get("sortOrder")).toBe("asc");
    });

    await waitFor(() => {
      expect(getLatestProductCall()?.[1]).toEqual(
        expect.objectContaining({
          query: expect.objectContaining({
            sortBy: "price",
            sortOrder: "asc"
          })
        })
      );
    });
  }, 10000);

  it("collapses product filters by default and expands them from the header control", async () => {
    renderProductList("/products");

    await screen.findByRole("listitem", undefined, { timeout: 8000 });

    const toggleButton = screen.getByRole("button", {
      name: "検索条件を開く"
    });

    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("キーワード")).not.toBeInTheDocument();

    fireEvent.click(toggleButton);

    expect(
      screen.getByRole("button", { name: "検索条件を閉じる" })
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("キーワード")).toBeInTheDocument();
  }, 10000);

  it("shows a navigation notice from product detail", async () => {
    renderProductList({
      pathname: "/products",
      state: {
        notice: {
          message: "商品を削除しました。",
          type: "success"
        }
      }
    });

    expect(
      await screen.findByText("商品を削除しました。", undefined, {
        timeout: 8000
      })
    ).toBeInTheDocument();
  }, 10000);

  it("applies filters through the URL and keeps sold results enabled", async () => {
    renderProductList("/products");

    await ensureProductFiltersOpen();
    await screen.findByLabelText("キーワード", undefined, { timeout: 8000 });

    fireEvent.change(screen.getByLabelText("キーワード"), {
      target: { value: "gold" }
    });
    fireEvent.change(screen.getByLabelText("ステータス"), {
      target: { value: "sold" }
    });
    fireEvent.change(screen.getByLabelText("特注"), {
      target: { value: "only" }
    });
    fireEvent.change(screen.getByLabelText("在庫限り"), {
      target: { value: "exclude" }
    });

    expect(screen.getByLabelText("販売済み")).toHaveValue("true");
    expect(screen.getByLabelText("販売済み")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "絞り込む" }));

    await waitFor(() => {
      const locationSearch =
        screen.getByTestId("location-probe").textContent ?? "";
      const searchParams = new URLSearchParams(locationSearch);

      expect(searchParams.get("keyword")).toBe("gold");
      expect(searchParams.get("status")).toBe("sold");
      expect(searchParams.get("includeSold")).toBe("true");
      expect(searchParams.get("customOrder")).toBe("only");
      expect(searchParams.get("limitedStock")).toBe("exclude");
    });

    const productCall = getLatestProductCall();
    expect(productCall).toBeDefined();
    expect(productCall?.[1]).toEqual(
      expect.objectContaining({
        query: expect.objectContaining({
          includeSold: true,
          keyword: "gold",
          customOrder: "only",
          limitedStock: "exclude",
          page: 1,
          status: "sold"
        })
      })
    );
  }, 10000);

  it("keeps the previous product list visible while filter results are refetching", async () => {
    renderProductList("/products");

    await screen.findByText("Blue Ribbon", undefined, { timeout: 8000 });
    await ensureProductFiltersOpen();

    const keywordInput = screen.getByRole("searchbox");

    fireEvent.change(keywordInput, {
      target: { value: "delayed" }
    });
    fireEvent.submit(keywordInput.closest("form") as HTMLFormElement);

    await waitFor(() => {
      const locationSearch =
        screen.getByTestId("location-probe").textContent ?? "";
      expect(new URLSearchParams(locationSearch).get("keyword")).toBe(
        "delayed"
      );
      expect(resolveDelayedProducts).not.toBeNull();
    });

    expect(screen.getByText("Blue Ribbon")).toBeInTheDocument();

    resolveDelayedProducts?.({
      data: {
        items: [soldProduct]
      },
      meta: {
        hasNext: false,
        page: 1,
        pageSize: 50,
        totalCount: 1
      }
    });

    expect(await screen.findByText("Sold Ribbon")).toBeInTheDocument();
  }, 10000);

  it("shows a validation notice without applying invalid search keywords", async () => {
    renderProductList("/products");

    await ensureProductFiltersOpen();
    await screen.findByLabelText("キーワード", undefined, { timeout: 8000 });

    fireEvent.change(screen.getByLabelText("キーワード"), {
      target: { value: "a".repeat(101) }
    });
    fireEvent.click(screen.getByRole("button", { name: "絞り込む" }));

    expect(
      await screen.findByText("検索条件を確認してください。", undefined, {
        timeout: 8000
      })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("location-probe").textContent).toBe("");
    });
  }, 10000);

  it("shows a validation notice when URL query values are invalid", async () => {
    renderProductList(`/products?keyword=${"a".repeat(101)}`);

    expect(
      await screen.findByText("検索条件を確認してください。", undefined, {
        timeout: 8000
      })
    ).toBeInTheDocument();

    const productCall = getLatestProductCall();
    expect(productCall).toBeDefined();
    expect(productCall?.[1]).toEqual(
      expect.objectContaining({
        query: expect.objectContaining({
          page: 1,
          pageSize: 50
        })
      })
    );
  }, 10000);

  it("switches the page size through the filter panel", async () => {
    renderProductList("/products");

    await ensureProductFiltersOpen();

    const pageSizeSelect = await screen.findByLabelText("表示件数", undefined, {
      timeout: 8000
    });

    expect(
      within(pageSizeSelect)
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["50件", "100件", "200件"]);

    fireEvent.change(pageSizeSelect, { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "絞り込む" }));

    await waitFor(() => {
      const locationSearch =
        screen.getByTestId("location-probe").textContent ?? "";
      const searchParams = new URLSearchParams(locationSearch);

      expect(searchParams.get("pageSize")).toBe("200");
      expect(searchParams.get("page")).toBeNull();
    });

    await waitFor(() => {
      expect(getLatestProductCall()?.[1]).toEqual(
        expect.objectContaining({
          query: expect.objectContaining({
            page: 1,
            pageSize: 200
          })
        })
      );
    });
  }, 10000);

  it("moves between pages with the pagination controls", async () => {
    renderProductList("/products?pageSize=1");

    await screen.findByRole("listitem", undefined, { timeout: 8000 });

    fireEvent.click(screen.getByRole("button", { name: "次へ" }));

    await waitFor(() => {
      const locationSearch =
        screen.getByTestId("location-probe").textContent ?? "";
      const searchParams = new URLSearchParams(locationSearch);

      expect(searchParams.get("page")).toBe("2");
      expect(searchParams.get("pageSize")).toBe("1");
    });

    await screen.findByRole("listitem", undefined, { timeout: 8000 });

    const productCall = getLatestProductCall();
    expect(productCall).toBeDefined();
    expect(productCall?.[1]).toEqual(
      expect.objectContaining({
        query: expect.objectContaining({
          page: 2,
          pageSize: 1
        })
      })
    );
  }, 10000);

  it("shows an empty state and clears filters back to the default view", async () => {
    renderProductList("/products?keyword=no-match");

    expect(
      await screen.findByText(
        "条件に合う商品が見つかりませんでした。",
        undefined,
        {
          timeout: 8000
        }
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "条件をクリア" })[1]);

    await waitFor(() => {
      const locationSearch =
        screen.getByTestId("location-probe").textContent ?? "";
      const searchParams = new URLSearchParams(locationSearch);

      expect(searchParams.get("keyword")).toBeNull();
      expect(searchParams.get("status")).toBeNull();
    });

    await screen.findByRole("listitem", undefined, { timeout: 8000 });
  }, 10000);

  it("shows a retry action when product loading fails", async () => {
    productsMode = "error";
    renderProductList("/products");

    expect(
      await screen.findByRole("alert", undefined, { timeout: 8000 })
    ).toBeInTheDocument();

    productsMode = "success";
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));

    await screen.findByRole("listitem", undefined, { timeout: 8000 });
  }, 10000);

  it("prints selected QR codes in bulk from one selected product", async () => {
    renderProductList("/products?keyword=bulk");

    await screen.findByText("Bulk Product 01", undefined, { timeout: 8000 });

    fireEvent.click(screen.getByRole("button", { name: "まとめて印刷" }));

    fireEvent.click(screen.getByRole("listitem", { name: "Bulk Product 01" }));
    expect(screen.getByText("1 / 30件選択中")).toBeInTheDocument();
    expect(
      screen.getByRole("listitem", { name: "Bulk Product 01" })
    ).toHaveClass("product-list-card--selected");

    fireEvent.click(screen.getByRole("listitem", { name: "Bulk Product 01" }));
    expect(screen.getByText("0 / 30件選択中")).toBeInTheDocument();
    expect(
      screen.getByRole("listitem", { name: "Bulk Product 01" })
    ).not.toHaveClass("product-list-card--selected");

    fireEvent.click(screen.getByRole("listitem", { name: "Bulk Product 01" }));
    expect(screen.getByText("1 / 30件選択中")).toBeInTheDocument();

    const printArea = screen.getByLabelText("まとめて印刷用QRコード");
    expect(within(printArea).getAllByRole("listitem")).toHaveLength(1);
    expect(within(printArea).getByText("Bulk Product 01")).toBeInTheDocument();
    expect(within(printArea).getByText("HM-000001")).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "選択したQRを印刷" })
      ).toBeEnabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "選択したQRを印刷" }));

    expect(printMock).toHaveBeenCalledTimes(1);
  }, 10000);

  it("updates statuses in bulk after confirmation", async () => {
    apiClientMock.patch.mockResolvedValue({
      data: {
        status: "inStock",
        updatedProductIds: ["HM-000001", "HM-000002"],
        skippedProductIds: [],
        updatedAt: "2026-04-18T10:00:00.000Z"
      }
    });

    renderProductList("/products?keyword=bulk-status");

    await screen.findByText("Blue Ribbon", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );

    fireEvent.change(screen.getByLabelText("変更先ステータス"), {
      target: { value: "inStock" }
    });

    fireEvent.click(screen.getByRole("listitem", { name: "Blue Ribbon" }));
    fireEvent.click(screen.getByRole("listitem", { name: "Sold Ribbon" }));
    expect(screen.getByText("2件選択中")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "選択した商品を更新" })
    );

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "選択した2件を「在庫中」に更新します。よろしいですか？"
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "販売済からステータスを戻すと販売日時が解除されます。"
      )
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "更新する" }));

    await waitFor(() => {
      expect(apiClientMock.patch).toHaveBeenCalledWith(
        API_PATHS.productsStatus,
        {
          body: {
            productIds: ["HM-000001", "HM-000002"],
            status: "inStock"
          }
        }
      );
    });

    expect(
      await screen.findByText(
        "2件のステータスを「在庫中」に更新しました。",
        undefined,
        { timeout: 8000 }
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }, 10000);

  it("selects every search result across pages and updates them in bulk", async () => {
    apiClientMock.patch.mockResolvedValue({
      data: {
        status: "inStock",
        updatedProductIds: bulkAllProducts.map(
          (product) => product.productId
        ),
        skippedProductIds: [],
        updatedAt: "2026-04-18T10:00:00.000Z"
      }
    });

    renderProductList("/products?keyword=bulk-all");

    await screen.findByText("All Product 001", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );
    fireEvent.change(screen.getByLabelText("変更先ステータス"), {
      target: { value: "inStock" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "検索結果を全件選択" })
    );

    expect(
      await screen.findByText("250件選択中", undefined, { timeout: 8000 })
    ).toBeInTheDocument();

    const selectAllCalls = apiClientMock.get.mock.calls.filter(
      ([path, options]) =>
        path === API_PATHS.products && options?.query?.pageSize === 200
    );

    expect(
      selectAllCalls.map(([, options]) => options?.query?.page)
    ).toEqual([1, 2]);

    fireEvent.click(
      screen.getByRole("button", { name: "選択した商品を更新" })
    );

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "選択した250件を「在庫中」に更新します。よろしいですか？"
      )
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "更新する" }));

    await waitFor(() => {
      expect(apiClientMock.patch).toHaveBeenCalledWith(
        API_PATHS.productsStatus,
        {
          body: {
            productIds: bulkAllProducts.map((product) => product.productId),
            status: "inStock"
          }
        }
      );
    });

    expect(
      await screen.findByText(
        "250件のステータスを「在庫中」に更新しました。",
        undefined,
        { timeout: 8000 }
      )
    ).toBeInTheDocument();
  }, 10000);

  it("keeps the selection unchanged when search results exceed the bulk limit", async () => {
    renderProductList("/products?keyword=bulk-all-over-limit");

    await screen.findByText("All Product 001", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "検索結果を全件選択" })
    );

    expect(
      await screen.findByText(
        "検索結果が1000件を超えるため全件選択できません。検索条件を絞り込んでください。",
        undefined,
        { timeout: 8000 }
      )
    ).toBeInTheDocument();
    expect(screen.getByText("0件選択中")).toBeInTheDocument();

    // 超過が確定した時点で2ページ目以降は取得しない
    const selectAllCalls = apiClientMock.get.mock.calls.filter(
      ([path, options]) =>
        path === API_PATHS.products && options?.query?.pageSize === 200
    );
    expect(selectAllCalls).toHaveLength(1);
  }, 10000);

  it("keeps the selection when merging results would exceed the bulk limit", async () => {
    renderProductList("/products?keyword=huge-a");

    await screen.findByText("Huge A 001", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "検索結果を全件選択" })
    );

    expect(
      await screen.findByText("600件選択中", undefined, { timeout: 8000 })
    ).toBeInTheDocument();

    await ensureProductFiltersOpen();
    fireEvent.change(screen.getByLabelText("キーワード"), {
      target: { value: "huge-b" }
    });
    fireEvent.click(screen.getByRole("button", { name: "絞り込む" }));

    await screen.findByText("Huge B 001", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "検索結果を全件選択" })
    );

    expect(
      await screen.findByText(
        "選択済みの商品と合わせて1000件を超えるため選択できません。選択を解除するか検索条件を絞り込んでください。",
        undefined,
        { timeout: 8000 }
      )
    ).toBeInTheDocument();
    expect(screen.getByText("600件選択中")).toBeInTheDocument();
  }, 15000);

  it("shows an error and keeps the selection empty when select-all fails midway", async () => {
    renderProductList("/products?keyword=bulk-all-error");

    await screen.findByText("All Product 001", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "検索結果を全件選択" })
    );

    expect(
      await screen.findByText(
        "検索結果の全件選択に失敗しました。再度お試しください。",
        undefined,
        { timeout: 8000 }
      )
    ).toBeInTheDocument();
    expect(screen.getByText("0件選択中")).toBeInTheDocument();
    expect(apiClientMock.patch).not.toHaveBeenCalled();
  }, 10000);

  it("allows selecting more than one hundred products for bulk status update", async () => {
    renderProductList("/products?keyword=bulk-all");

    await screen.findByText("All Product 001", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "検索結果を全件選択" })
    );

    await screen.findByText("250件選択中", undefined, { timeout: 8000 });

    expect(
      screen.getByLabelText("All Product 001をステータス更新対象に選択")
    ).toBeEnabled();
    expect(
      screen.getByLabelText("All Product 050をステータス更新対象に選択")
    ).toBeChecked();
  }, 10000);

  it("requires a target status and a selection before bulk updating", async () => {
    renderProductList("/products?keyword=bulk-status");

    await screen.findByText("Blue Ribbon", undefined, { timeout: 8000 });

    fireEvent.click(
      screen.getByRole("button", { name: "ステータス一括更新" })
    );

    fireEvent.click(
      screen.getByRole("button", { name: "選択した商品を更新" })
    );
    expect(
      screen.getByText("変更先のステータスを選択してください。")
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("変更先ステータス"), {
      target: { value: "marche" }
    });
    fireEvent.click(
      screen.getByRole("button", { name: "選択した商品を更新" })
    );
    expect(
      screen.getByText("ステータスを変更する商品を1件以上選択してください。")
    ).toBeInTheDocument();

    expect(apiClientMock.patch).not.toHaveBeenCalled();
  }, 10000);

  it("limits bulk QR printing selection to thirty products", async () => {
    renderProductList("/products?keyword=bulk");

    await screen.findByText("Bulk Product 01", undefined, { timeout: 8000 });

    fireEvent.click(screen.getByRole("button", { name: "まとめて印刷" }));
    fireEvent.click(screen.getByRole("listitem", { name: "Bulk Product 01" }));

    expect(
      screen.getByLabelText("Bulk Product 31を印刷対象に選択")
    ).toBeEnabled();

    for (const product of bulkPrintProducts.slice(1, 30)) {
      fireEvent.click(screen.getByLabelText(`${product.name}を印刷対象に選択`));
    }

    expect(screen.getByText("30 / 30件選択中")).toBeInTheDocument();
    expect(
      screen.getByLabelText("Bulk Product 31を印刷対象に選択")
    ).toBeDisabled();

    const printArea = screen.getByLabelText("まとめて印刷用QRコード");
    expect(within(printArea).getAllByRole("listitem")).toHaveLength(30);
    expect(within(printArea).getByText("Bulk Product 01")).toBeInTheDocument();
    expect(within(printArea).getByText("HM-000030")).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "選択したQRを印刷" })
      ).toBeEnabled();
    });
  }, 10000);

  it("scrolls to the bulk print selection toolbar when bulk print mode starts", async () => {
    const headerElement = document.createElement("header");
    headerElement.className = "app-header";
    document.body.append(headerElement);

    renderProductList("/products?keyword=bulk");

    await screen.findByText("Bulk Product 01", undefined, { timeout: 8000 });

    fireEvent.click(screen.getByRole("button", { name: "まとめて印刷" }));

    expect(
      screen
        .getByRole("heading", { name: "まとめて印刷" })
        .closest(".product-list-print-toolbar")
    ).toHaveStyle({ top: "92px" });

    await waitFor(() => {
      expect(scrollToMock).toHaveBeenCalledWith({
        behavior: "smooth",
        top: 728
      });
    });
  }, 10000);
});
