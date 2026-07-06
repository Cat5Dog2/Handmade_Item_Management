import type {
  CategoryListData,
  ProductBulkStatusUpdateData,
  ProductListData,
  ProductListItem,
  ProductListMeta,
  ProductListQuery,
  ProductFlagFilter,
  ProductSortBy,
  ProductStatus,
  SortOrder,
  TagListData
} from "@handmade/shared";
import {
  API_PATHS,
  MAX_PRODUCT_BULK_STATUS_UPDATE_COUNT,
  PRODUCT_STATUS_LABELS,
  PRODUCT_STATUSES,
  productListQuerySchema
} from "@handmade/shared";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient
} from "@tanstack/react-query";
import { toString as generateQRCodeSvg } from "qrcode";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams
} from "react-router-dom";
import { getApiErrorDisplayMessage } from "../api/api-error-display";
import { useApiClient } from "../api/api-client-context";
import { queryKeys } from "../api/query-keys";
import {
  ScreenEmptyState,
  ScreenErrorState,
  ScreenLoadingState
} from "../components/screen-states";
import {
  parseListQuery,
  useNavigationNotice,
  type ListQueryParseResult,
  type PageNotice
} from "../lists/list-query";
import { APP_NAME, PRODUCT_ERROR_MESSAGES } from "../messages/display-messages";
import { formatJstDateTime } from "../utils/date-formatters";

type ProductListQueryParseResult = ListQueryParseResult<ProductListQuery>;

interface ProductListFilterState {
  categoryId: string;
  customOrder: ProductFlagFilter;
  includeSold: boolean;
  keyword: string;
  limitedStock: ProductFlagFilter;
  pageSize: number;
  sortBy: ProductSortBy;
  sortOrder: SortOrder;
  status: ProductStatus | "";
  tagId: string;
}

interface ProductQrPrintItem {
  name: string;
  productId: string;
  qrCodeValue: string;
}

interface ProductStatusUpdateItem {
  name: string;
  productId: string;
  status: ProductStatus;
}

const DEFAULT_PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;
const BULK_QR_PRINT_LIMIT = 30;
const BULK_STATUS_UPDATE_LIMIT = MAX_PRODUCT_BULK_STATUS_UPDATE_COUNT;
// 全件選択はAPIのpageSize上限(200)でページを巡回して取得する
const BULK_STATUS_SELECT_ALL_PAGE_SIZE = 200;
const BULK_STATUS_SOLD_ROLLBACK_WARNING =
  "販売済からステータスを戻すと販売日時が解除されます。";
const BULK_STATUS_NO_TARGET_MESSAGE = "変更先のステータスを選択してください。";
const BULK_STATUS_NO_SELECTION_MESSAGE =
  "ステータスを変更する商品を1件以上選択してください。";
const BULK_STATUS_UPDATE_FAILED_MESSAGE =
  "ステータスの一括更新に失敗しました。再度お試しください。";
const BULK_STATUS_SELECT_ALL_FAILED_MESSAGE =
  "検索結果の全件選択に失敗しました。再度お試しください。";
const BULK_STATUS_SELECT_ALL_OVER_LIMIT_MESSAGE = `検索結果が${BULK_STATUS_UPDATE_LIMIT}件を超えるため全件選択できません。検索条件を絞り込んでください。`;
const BULK_STATUS_MERGE_OVER_LIMIT_MESSAGE = `選択済みの商品と合わせて${BULK_STATUS_UPDATE_LIMIT}件を超えるため選択できません。選択を解除するか検索条件を絞り込んでください。`;
const BULK_PRINT_SCROLL_GAP_PX = 12;
const DEFAULT_QUERY: Required<
  Pick<
    ProductListQuery,
    | "customOrder"
    | "includeSold"
    | "limitedStock"
    | "page"
    | "pageSize"
    | "sortBy"
    | "sortOrder"
  >
> = {
  customOrder: "all",
  includeSold: true,
  limitedStock: "all",
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  sortBy: "updatedAt",
  sortOrder: "desc"
};

const DEFAULT_FILTER_STATE: ProductListFilterState = {
  categoryId: "",
  customOrder: DEFAULT_QUERY.customOrder,
  includeSold: true,
  keyword: "",
  limitedStock: DEFAULT_QUERY.limitedStock,
  pageSize: DEFAULT_QUERY.pageSize,
  sortBy: DEFAULT_QUERY.sortBy,
  sortOrder: DEFAULT_QUERY.sortOrder,
  status: "",
  tagId: ""
};
const PRODUCT_LIST_QUERY_ERROR_MESSAGE =
  "\u691c\u7d22\u6761\u4ef6\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002";

const productStatusBadgeClassNames: Record<ProductStatus, string> = {
  completed: "product-status-badge is-completed",
  consignmentSale: "product-status-badge is-consignment-sale",
  inProduction: "product-status-badge is-in-production",
  inStock: "product-status-badge is-in-stock",
  marche: "product-status-badge is-marche",
  sold: "product-status-badge is-sold"
};

function formatUpdatedAt(updatedAt: string) {
  return formatJstDateTime(updatedAt);
}

function normalizeProductListQuery(query: ProductListQuery): ProductListQuery {
  const normalized: ProductListQuery = {
    categoryId: query.categoryId,
    customOrder: query.customOrder ?? DEFAULT_QUERY.customOrder,
    includeSold: query.includeSold ?? DEFAULT_QUERY.includeSold,
    keyword: query.keyword,
    limitedStock: query.limitedStock ?? DEFAULT_QUERY.limitedStock,
    page: query.page ?? DEFAULT_QUERY.page,
    pageSize: query.pageSize ?? DEFAULT_QUERY.pageSize,
    sortBy: query.sortBy ?? DEFAULT_QUERY.sortBy,
    sortOrder: query.sortOrder ?? DEFAULT_QUERY.sortOrder,
    status: query.status,
    tagId: query.tagId
  };

  if (normalized.status === "sold") {
    return {
      ...normalized,
      includeSold: true
    };
  }

  return normalized;
}

function parseProductListQuery(
  searchParams: URLSearchParams
): ProductListQueryParseResult {
  return parseListQuery(
    productListQuerySchema,
    searchParams,
    DEFAULT_QUERY as ProductListQuery,
    PRODUCT_LIST_QUERY_ERROR_MESSAGE,
    normalizeProductListQuery
  );
}

function toFilterState(query: ProductListQuery): ProductListFilterState {
  return {
    categoryId: query.categoryId ?? "",
    customOrder: query.customOrder ?? DEFAULT_QUERY.customOrder,
    includeSold: query.includeSold ?? DEFAULT_QUERY.includeSold,
    keyword: query.keyword ?? "",
    limitedStock: query.limitedStock ?? DEFAULT_QUERY.limitedStock,
    pageSize: query.pageSize ?? DEFAULT_QUERY.pageSize,
    sortBy: query.sortBy ?? DEFAULT_QUERY.sortBy,
    sortOrder: query.sortOrder ?? DEFAULT_QUERY.sortOrder,
    status: query.status ?? "",
    tagId: query.tagId ?? ""
  };
}

function buildProductListRequestQuery(query: ProductListQuery) {
  return {
    categoryId: query.categoryId,
    customOrder: query.customOrder,
    includeSold: query.includeSold,
    keyword: query.keyword,
    limitedStock: query.limitedStock,
    page: query.page,
    pageSize: query.pageSize,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
    status: query.status,
    tagId: query.tagId
  };
}

function buildSearchParams(filters: ProductListFilterState, page: number) {
  const searchParams = new URLSearchParams();
  const keyword = filters.keyword.trim();
  const status = filters.status || undefined;
  const includeSold = status === "sold" ? true : filters.includeSold;

  if (keyword) {
    searchParams.set("keyword", keyword);
  }

  if (filters.categoryId) {
    searchParams.set("categoryId", filters.categoryId);
  }

  if (filters.tagId) {
    searchParams.set("tagId", filters.tagId);
  }

  if (filters.customOrder !== DEFAULT_QUERY.customOrder) {
    searchParams.set("customOrder", filters.customOrder);
  }

  if (filters.limitedStock !== DEFAULT_QUERY.limitedStock) {
    searchParams.set("limitedStock", filters.limitedStock);
  }

  if (status) {
    searchParams.set("status", status);
  }

  if (filters.sortBy !== DEFAULT_QUERY.sortBy) {
    searchParams.set("sortBy", filters.sortBy);
  }

  if (filters.sortOrder !== DEFAULT_QUERY.sortOrder) {
    searchParams.set("sortOrder", filters.sortOrder);
  }

  if (page !== DEFAULT_QUERY.page) {
    searchParams.set("page", String(page));
  }

  if (filters.pageSize !== DEFAULT_QUERY.pageSize) {
    searchParams.set("pageSize", String(filters.pageSize));
  }

  if (!includeSold) {
    searchParams.set("includeSold", "false");
  } else if (status === "sold") {
    searchParams.set("includeSold", "true");
  }

  return searchParams;
}

function isDefaultFilterState(filters: ProductListFilterState) {
  return (
    filters.categoryId === DEFAULT_FILTER_STATE.categoryId &&
    filters.customOrder === DEFAULT_FILTER_STATE.customOrder &&
    filters.includeSold === DEFAULT_FILTER_STATE.includeSold &&
    filters.keyword === DEFAULT_FILTER_STATE.keyword &&
    filters.limitedStock === DEFAULT_FILTER_STATE.limitedStock &&
    filters.pageSize === DEFAULT_FILTER_STATE.pageSize &&
    filters.sortBy === DEFAULT_FILTER_STATE.sortBy &&
    filters.sortOrder === DEFAULT_FILTER_STATE.sortOrder &&
    filters.status === DEFAULT_FILTER_STATE.status &&
    filters.tagId === DEFAULT_FILTER_STATE.tagId
  );
}

function hasAppliedProductFilters(query: ProductListQuery) {
  return (
    !isDefaultFilterState(toFilterState(query)) ||
    (query.page ?? DEFAULT_QUERY.page) !== DEFAULT_QUERY.page
  );
}

function EmptyImagePlaceholder() {
  return <div className="product-list-card__image-placeholder">画像なし</div>;
}

function toProductQrPrintItem(product: ProductListItem): ProductQrPrintItem {
  return {
    name: product.name,
    productId: product.productId,
    qrCodeValue: product.productId
  };
}

function ProductListCardContent({ product }: { product: ProductListItem }) {
  return (
    <>
      <div className="product-list-card__image">
        {product.thumbnailUrl ? (
          <img
            alt={product.name}
            className="product-list-card__image-element"
            loading="lazy"
            src={product.thumbnailUrl}
          />
        ) : (
          <EmptyImagePlaceholder />
        )}
      </div>

      <div className="product-list-card__body">
        <div className="product-list-card__header">
          <div>
            <p className="product-list-card__product-id">{product.productId}</p>
            <h3
              id={`product-name-${product.productId}`}
              className="product-list-card__title"
            >
              {product.name}
            </h3>
          </div>
          <div className="product-list-card__badges">
            {product.isCustomOrder ? (
              <span className="management-badge is-custom-order">特注</span>
            ) : null}
            {product.isLimitedStock ? (
              <span className="management-badge is-limited-stock">在庫限り</span>
            ) : null}
            <span className={productStatusBadgeClassNames[product.status]}>
              {PRODUCT_STATUS_LABELS[product.status]}
            </span>
          </div>
        </div>

        <dl className="product-list-card__details">
          <div>
            <dt>カテゴリ</dt>
            <dd>{product.categoryName ?? "未設定"}</dd>
          </div>
          <div>
            <dt>更新日時</dt>
            <dd>{formatUpdatedAt(product.updatedAt)}</dd>
          </div>
        </dl>
      </div>
    </>
  );
}

function getAppHeaderHeight() {
  return (
    document.querySelector<HTMLElement>(".app-header")?.getBoundingClientRect()
      .height ?? 0
  );
}

function getBulkPrintToolbarStickyTop() {
  return `${getAppHeaderHeight() + BULK_PRINT_SCROLL_GAP_PX}px`;
}

export function ProductListPage() {
  const apiClient = useApiClient();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchParamsString = searchParams.toString();
  const currentQueryParseResult = useMemo(
    () => parseProductListQuery(new URLSearchParams(searchParamsString)),
    [searchParamsString]
  );
  const currentQuery = currentQueryParseResult.query;
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const [draftFilters, setDraftFilters] = useState<ProductListFilterState>(() =>
    toFilterState(currentQuery)
  );
  const [isBulkPrintMode, setIsBulkPrintMode] = useState(false);
  const [selectedPrintProducts, setSelectedPrintProducts] = useState<
    ProductQrPrintItem[]
  >([]);
  const [bulkPrintQrSvgs, setBulkPrintQrSvgs] = useState<
    Record<string, string>
  >({});
  const [hasBulkPrintQrError, setHasBulkPrintQrError] = useState(false);
  const [isBulkStatusMode, setIsBulkStatusMode] = useState(false);
  const [selectedStatusProducts, setSelectedStatusProducts] = useState<
    ProductStatusUpdateItem[]
  >([]);
  const [bulkStatusTarget, setBulkStatusTarget] = useState<ProductStatus | "">(
    ""
  );
  const [isBulkStatusConfirmOpen, setIsBulkStatusConfirmOpen] = useState(false);
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(
    () =>
      hasAppliedProductFilters(currentQuery) ||
      Boolean(currentQueryParseResult.errorMessage)
  );
  const [bulkPrintScrollRequest, setBulkPrintScrollRequest] = useState(0);
  const [bulkPrintToolbarStickyTop, setBulkPrintToolbarStickyTop] = useState(
    `${BULK_PRINT_SCROLL_GAP_PX}px`
  );
  const bulkPrintToolbarRef = useRef<HTMLDivElement | null>(null);
  const previousIncludeSoldRef = useRef(DEFAULT_FILTER_STATE.includeSold);
  const isSelectionMode = isBulkPrintMode || isBulkStatusMode;

  useEffect(() => {
    setDraftFilters(toFilterState(currentQuery));

    if (currentQuery.status !== "sold") {
      previousIncludeSoldRef.current = currentQuery.includeSold ?? true;
    }
  }, [currentQuery]);

  useEffect(() => {
    if (
      currentQueryParseResult.errorMessage ||
      hasAppliedProductFilters(currentQuery)
    ) {
      setIsFilterPanelOpen(true);
    }
  }, [currentQuery, currentQueryParseResult.errorMessage]);

  useNavigationNotice(location, navigate, setNotice);

  useEffect(() => {
    if (selectedPrintProducts.length === 0) {
      setBulkPrintQrSvgs({});
      setHasBulkPrintQrError(false);
      return;
    }

    let isCurrent = true;
    setHasBulkPrintQrError(false);

    void Promise.all(
      selectedPrintProducts.map(async (product) => {
        const svg = await generateQRCodeSvg(product.qrCodeValue, {
          errorCorrectionLevel: "M",
          margin: 2,
          type: "svg",
          width: 160
        });

        return [product.productId, svg] as const;
      })
    )
      .then((entries) => {
        if (isCurrent) {
          setBulkPrintQrSvgs(Object.fromEntries(entries));
        }
      })
      .catch(() => {
        if (isCurrent) {
          setHasBulkPrintQrError(true);
          setBulkPrintQrSvgs({});
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [selectedPrintProducts]);

  useEffect(() => {
    if (!isSelectionMode) {
      return;
    }

    const updateBulkPrintToolbarStickyTop = () => {
      setBulkPrintToolbarStickyTop(getBulkPrintToolbarStickyTop());
    };

    updateBulkPrintToolbarStickyTop();
    window.addEventListener("resize", updateBulkPrintToolbarStickyTop);

    return () => {
      window.removeEventListener("resize", updateBulkPrintToolbarStickyTop);
    };
  }, [isSelectionMode]);

  useEffect(() => {
    if (!isSelectionMode || bulkPrintScrollRequest === 0) {
      return;
    }

    const animationFrameId = window.requestAnimationFrame(() => {
      const toolbarElement = bulkPrintToolbarRef.current;

      if (!toolbarElement) {
        return;
      }

      const headerHeight = getAppHeaderHeight();
      const toolbarTop =
        toolbarElement.getBoundingClientRect().top + window.scrollY;

      window.scrollTo({
        behavior: "smooth",
        top: Math.max(toolbarTop - headerHeight - BULK_PRINT_SCROLL_GAP_PX, 0)
      });
    });

    return () => {
      window.cancelAnimationFrame(animationFrameId);
    };
  }, [bulkPrintScrollRequest, isSelectionMode]);

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories.list,
    queryFn: async () => {
      const response = await apiClient.get<CategoryListData>(
        API_PATHS.categories
      );

      return response.data;
    }
  });

  const tagsQuery = useQuery({
    queryKey: queryKeys.tags.list,
    queryFn: async () => {
      const response = await apiClient.get<TagListData>(API_PATHS.tags);

      return response.data;
    }
  });

  const productsQuery = useQuery({
    queryKey: queryKeys.products.list(currentQuery),
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<ProductListData, ProductListMeta>(
        API_PATHS.products,
        {
          query: buildProductListRequestQuery(currentQuery),
          signal
        }
      );

      return response;
    }
  });

  const categories = categoriesQuery.data?.items ?? [];
  const tags = tagsQuery.data?.items ?? [];
  const productItems = productsQuery.data?.data.items ?? [];
  const productMeta = productsQuery.data?.meta;
  const isInitialLoading = productsQuery.isPending;
  const hasAppliedFilters = hasAppliedProductFilters(currentQuery);
  const hasActiveFilters =
    !isDefaultFilterState(draftFilters) ||
    (currentQuery.page ?? DEFAULT_QUERY.page) !== DEFAULT_QUERY.page;

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const includeSold =
      draftFilters.status === "sold" ? true : draftFilters.includeSold;
    const nextQueryInput: ProductListQuery = {
      categoryId: draftFilters.categoryId || undefined,
      customOrder: draftFilters.customOrder,
      includeSold,
      keyword: draftFilters.keyword || undefined,
      limitedStock: draftFilters.limitedStock,
      page: DEFAULT_QUERY.page,
      pageSize: draftFilters.pageSize,
      sortBy: draftFilters.sortBy,
      sortOrder: draftFilters.sortOrder,
      status: draftFilters.status || undefined,
      tagId: draftFilters.tagId || undefined
    };
    const parsedNextQuery = productListQuerySchema.safeParse(nextQueryInput);

    if (!parsedNextQuery.success) {
      setIsFilterPanelOpen(true);
      setNotice({
        message: PRODUCT_LIST_QUERY_ERROR_MESSAGE,
        type: "error"
      });
      return;
    }

    const nextQuery = normalizeProductListQuery(parsedNextQuery.data);
    setNotice(null);
    setSearchParams(
      buildSearchParams(toFilterState(nextQuery), DEFAULT_QUERY.page)
    );
  };

  const clearFilters = () => {
    setNotice(null);
    previousIncludeSoldRef.current = DEFAULT_FILTER_STATE.includeSold;
    setDraftFilters(DEFAULT_FILTER_STATE);
    setIsFilterPanelOpen(false);
    setSearchParams(buildSearchParams(DEFAULT_FILTER_STATE, 1));
  };

  const movePage = (nextPage: number) => {
    setNotice(null);
    setSearchParams(buildSearchParams(toFilterState(currentQuery), nextPage));
  };

  const handleStatusChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const nextStatus = event.target.value as ProductStatus | "";

    setDraftFilters((current) => {
      if (nextStatus === "sold") {
        previousIncludeSoldRef.current = current.includeSold;

        return {
          ...current,
          includeSold: true,
          status: nextStatus
        };
      }

      return {
        ...current,
        includeSold:
          current.status === "sold"
            ? previousIncludeSoldRef.current
            : current.includeSold,
        status: nextStatus
      };
    });
  };

  const stopBulkStatusModeState = () => {
    setIsBulkStatusMode(false);
    setSelectedStatusProducts([]);
    setBulkStatusTarget("");
    setIsBulkStatusConfirmOpen(false);
  };

  const startBulkPrintMode = () => {
    setNotice(null);
    stopBulkStatusModeState();
    setBulkPrintToolbarStickyTop(getBulkPrintToolbarStickyTop());
    setIsBulkPrintMode(true);
    setBulkPrintScrollRequest((current) => current + 1);
  };

  const stopBulkPrintMode = () => {
    setNotice(null);
    setIsBulkPrintMode(false);
    setSelectedPrintProducts([]);
  };

  const bulkStatusMutation = useMutation({
    mutationFn: async (input: {
      productIds: string[];
      status: ProductStatus;
    }) => {
      const response = await apiClient.patch<ProductBulkStatusUpdateData>(
        API_PATHS.productsStatus,
        {
          body: input
        }
      );

      return response.data;
    },
    onSuccess: (data) => {
      const statusLabel = PRODUCT_STATUS_LABELS[data.status];
      const updatedCount = data.updatedProductIds.length;
      const skippedCount = data.skippedProductIds.length;
      const message =
        updatedCount === 0
          ? `選択した商品はすべて「${statusLabel}」のため変更はありません。`
          : skippedCount > 0
            ? `${updatedCount}件のステータスを「${statusLabel}」に更新しました。（${skippedCount}件は変更なし）`
            : `${updatedCount}件のステータスを「${statusLabel}」に更新しました。`;

      stopBulkStatusModeState();
      setNotice({ message, type: "success" });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: (error) => {
      setIsBulkStatusConfirmOpen(false);
      setNotice({
        message: getApiErrorDisplayMessage(error, {
          fallbackMessage: BULK_STATUS_UPDATE_FAILED_MESSAGE
        }),
        type: "error"
      });
    }
  });

  const startBulkStatusMode = () => {
    setNotice(null);
    setIsBulkPrintMode(false);
    setSelectedPrintProducts([]);
    setBulkPrintToolbarStickyTop(getBulkPrintToolbarStickyTop());
    setIsBulkStatusMode(true);
    setBulkPrintScrollRequest((current) => current + 1);
  };

  const stopBulkStatusMode = () => {
    setNotice(null);
    stopBulkStatusModeState();
  };

  const clearBulkStatusSelection = () => {
    setNotice(null);
    setSelectedStatusProducts([]);
  };

  const toggleStatusProduct = (
    product: ProductListItem,
    isSelected: boolean
  ) => {
    setNotice(null);
    setSelectedStatusProducts((current) => {
      if (!isSelected) {
        return current.filter((item) => item.productId !== product.productId);
      }

      if (current.some((item) => item.productId === product.productId)) {
        return current;
      }

      if (current.length >= BULK_STATUS_UPDATE_LIMIT) {
        return current;
      }

      return [
        ...current,
        {
          name: product.name,
          productId: product.productId,
          status: product.status
        }
      ];
    });
  };

  const mergeStatusProducts = (products: ProductListItem[]) => {
    setSelectedStatusProducts((current) => {
      const next = [...current];

      for (const product of products) {
        if (next.length >= BULK_STATUS_UPDATE_LIMIT) {
          break;
        }

        if (next.some((item) => item.productId === product.productId)) {
          continue;
        }

        next.push({
          name: product.name,
          productId: product.productId,
          status: product.status
        });
      }

      return next;
    });
  };

  const wouldExceedStatusLimit = (products: ProductListItem[]) => {
    const additionCount = products.filter(
      (product) =>
        !selectedStatusProducts.some(
          (item) => item.productId === product.productId
        )
    ).length;

    return (
      selectedStatusProducts.length + additionCount > BULK_STATUS_UPDATE_LIMIT
    );
  };

  const selectAllVisibleStatusProducts = () => {
    setNotice(null);

    if (wouldExceedStatusLimit(productItems)) {
      setNotice({
        message: BULK_STATUS_MERGE_OVER_LIMIT_MESSAGE,
        type: "error"
      });
      return;
    }

    mergeStatusProducts(productItems);
  };

  const selectAllStatusResultsMutation = useMutation({
    mutationFn: async () => {
      const requestQuery = buildProductListRequestQuery(currentQuery);
      const items: ProductListItem[] = [];
      let page = 1;
      let lastPage = 1;
      let totalCount = 0;

      do {
        const response = await apiClient.get<ProductListData, ProductListMeta>(
          API_PATHS.products,
          {
            query: {
              ...requestQuery,
              page,
              pageSize: BULK_STATUS_SELECT_ALL_PAGE_SIZE
            }
          }
        );

        totalCount = response.meta?.totalCount ?? response.data.items.length;

        // 上限超過が確定した時点で残りページの取得を打ち切る
        if (totalCount > BULK_STATUS_UPDATE_LIMIT) {
          return { items: [], totalCount };
        }

        items.push(...response.data.items);

        if (!response.meta?.hasNext) {
          break;
        }

        lastPage = Math.max(
          Math.ceil(totalCount / BULK_STATUS_SELECT_ALL_PAGE_SIZE),
          1
        );
        page += 1;
      } while (page <= lastPage);

      return { items, totalCount };
    },
    onSuccess: ({ items, totalCount }) => {
      // 取得完了前に選択モードを離れた場合は選択状態を復元しない
      if (!isBulkStatusMode) {
        return;
      }

      // 上限を超える場合は選択状態を変更せず、条件の絞り込みを促す
      if (totalCount > BULK_STATUS_UPDATE_LIMIT) {
        setNotice({
          message: BULK_STATUS_SELECT_ALL_OVER_LIMIT_MESSAGE,
          type: "error"
        });
        return;
      }

      if (wouldExceedStatusLimit(items)) {
        setNotice({
          message: BULK_STATUS_MERGE_OVER_LIMIT_MESSAGE,
          type: "error"
        });
        return;
      }

      mergeStatusProducts(items);
    },
    onError: (error) => {
      setNotice({
        message: getApiErrorDisplayMessage(error, {
          fallbackMessage: BULK_STATUS_SELECT_ALL_FAILED_MESSAGE
        }),
        type: "error"
      });
    }
  });

  const selectAllStatusResults = () => {
    setNotice(null);
    selectAllStatusResultsMutation.mutate();
  };

  const requestBulkStatusUpdate = () => {
    if (!bulkStatusTarget) {
      setNotice({
        message: BULK_STATUS_NO_TARGET_MESSAGE,
        type: "error"
      });
      return;
    }

    if (selectedStatusProducts.length === 0) {
      setNotice({
        message: BULK_STATUS_NO_SELECTION_MESSAGE,
        type: "error"
      });
      return;
    }

    setNotice(null);
    setIsBulkStatusConfirmOpen(true);
  };

  const handleBulkStatusConfirm = () => {
    if (!bulkStatusTarget) {
      return;
    }

    bulkStatusMutation.mutate({
      productIds: selectedStatusProducts.map((item) => item.productId),
      status: bulkStatusTarget
    });
  };

  const clearBulkPrintSelection = () => {
    setNotice(null);
    setSelectedPrintProducts([]);
  };

  const togglePrintProduct = (
    product: ProductListItem,
    isSelected: boolean
  ) => {
    setNotice(null);
    setSelectedPrintProducts((current) => {
      if (!isSelected) {
        return current.filter((item) => item.productId !== product.productId);
      }

      if (current.some((item) => item.productId === product.productId)) {
        return current;
      }

      if (current.length >= BULK_QR_PRINT_LIMIT) {
        return current;
      }

      return [...current, toProductQrPrintItem(product)];
    });
  };

  const handleBulkPrint = () => {
    if (selectedPrintProducts.length === 0) {
      setNotice({
        message: "まとめて印刷する商品を1件以上選択してください。",
        type: "error"
      });
      return;
    }

    if (
      hasBulkPrintQrError ||
      selectedPrintProducts.some(
        (product) => !bulkPrintQrSvgs[product.productId]
      )
    ) {
      setNotice({
        message: "QRコードを生成できませんでした。再度お試しください。",
        type: "error"
      });
      return;
    }

    window.print();
  };

  if (isInitialLoading) {
    return (
      <section
        className="management-page product-list-page"
        aria-labelledby="products-title"
      >
        <div className="management-page__header">
          <p className="management-page__eyebrow">{APP_NAME}</p>
          <div className="product-list-page__header-row">
            <div>
              <h1 id="products-title">商品一覧</h1>
              <p className="management-page__lead">
                条件を整えて必要な一点へすばやくたどり着きます。
              </p>
            </div>
            <Link className="primary-button button-link" to="/products/new">
              商品登録
            </Link>
          </div>
        </div>
        <ScreenLoadingState message="商品一覧を読み込んでいます..." />
      </section>
    );
  }

  if (productsQuery.isError) {
    return (
      <section
        className="management-page product-list-page"
        aria-labelledby="products-title"
      >
        <div className="management-page__header">
          <p className="management-page__eyebrow">{APP_NAME}</p>
          <div className="product-list-page__header-row">
            <div>
              <h1 id="products-title">商品一覧</h1>
              <p className="management-page__lead">
                条件を整えて必要な一点へすばやくたどり着きます。
              </p>
            </div>
            <Link className="primary-button button-link" to="/products/new">
              商品登録
            </Link>
          </div>
        </div>
        <ScreenErrorState
          message={getApiErrorDisplayMessage(productsQuery.error, {
            fallbackMessage: PRODUCT_ERROR_MESSAGES.listFetchFailed
          })}
          onRetry={() => {
            void productsQuery.refetch();
          }}
        />
      </section>
    );
  }

  const totalCount = productMeta?.totalCount ?? productItems.length;
  const currentPage =
    productMeta?.page ?? currentQuery.page ?? DEFAULT_QUERY.page;
  const pageSize =
    productMeta?.pageSize ?? currentQuery.pageSize ?? DEFAULT_PAGE_SIZE;
  const lastPage = Math.max(Math.ceil(totalCount / pageSize), 1);
  const canGoPrevious = currentPage > 1;
  const canGoNext = productMeta?.hasNext ?? false;
  const selectedPrintCount = selectedPrintProducts.length;
  const canSelectMorePrintProducts = selectedPrintCount < BULK_QR_PRINT_LIMIT;
  const canPrintSelectedProducts =
    selectedPrintCount > 0 &&
    !hasBulkPrintQrError &&
    selectedPrintProducts.every((product) =>
      Boolean(bulkPrintQrSvgs[product.productId])
    );
  const selectedStatusCount = selectedStatusProducts.length;
  const canSelectMoreStatusProducts =
    selectedStatusCount < BULK_STATUS_UPDATE_LIMIT;
  const isBulkStatusBusy =
    bulkStatusMutation.isPending || selectAllStatusResultsMutation.isPending;
  const hasSoldRollbackSelection =
    bulkStatusTarget !== "" &&
    bulkStatusTarget !== "sold" &&
    selectedStatusProducts.some((item) => item.status === "sold");

  return (
    <section
      className="management-page product-list-page"
      aria-labelledby="products-title"
    >
      <div className="management-page__header">
        <p className="management-page__eyebrow">{APP_NAME}</p>
        <div className="product-list-page__header-row">
          <div>
            <h1 id="products-title">商品一覧</h1>
            <p className="management-page__lead">
              条件を整えて必要な一点へすばやくたどり着きます。
            </p>
          </div>
          <div className="product-list-page__header-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={startBulkPrintMode}
            >
              まとめて印刷
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={startBulkStatusMode}
            >
              ステータス一括更新
            </button>
            <Link className="primary-button button-link" to="/products/new">
              商品登録
            </Link>
          </div>
        </div>
        {productsQuery.isFetching ? (
          <p className="management-page__sync" role="status">
            最新の一覧を更新中です...
          </p>
        ) : null}
        {currentQueryParseResult.errorMessage || notice ? (
          <div
            className={
              notice?.type === "success" &&
              !currentQueryParseResult.errorMessage
                ? "management-page__notice is-success"
                : "management-page__notice is-error"
            }
            role={
              notice?.type === "success" &&
              !currentQueryParseResult.errorMessage
                ? "status"
                : "alert"
            }
          >
            <p>{currentQueryParseResult.errorMessage ?? notice?.message}</p>
          </div>
        ) : null}
      </div>

      <section
        className="management-page__section product-list-filters-section"
        aria-labelledby="product-filters-title"
      >
        <div className="management-page__section-header product-list-filters-section__header">
          <div>
            <h2
              id="product-filters-title"
              className="management-page__section-title"
            >
              検索条件
            </h2>
            <p className="management-page__section-summary">
              商品名、商品ID、説明、カテゴリ名、タグ名を対象に絞り込めます。
            </p>
            {hasAppliedFilters ? (
              <p className="product-list-filters-section__active">条件適用中</p>
            ) : null}
          </div>
          <button
            className="secondary-button product-list-filters-section__toggle"
            type="button"
            aria-controls="product-filters-panel"
            aria-expanded={isFilterPanelOpen}
            onClick={() => setIsFilterPanelOpen((current) => !current)}
          >
            {isFilterPanelOpen ? "検索条件を閉じる" : "検索条件を開く"}
          </button>
        </div>
        {isFilterPanelOpen ? (
          <form
            id="product-filters-panel"
            className="management-form product-list-filters"
            noValidate
            onSubmit={applyFilters}
          >
            <div className="management-form__grid product-list-filters__grid">
              <div className="auth-field product-list-filters__keyword">
                <label className="auth-field__label" htmlFor="product-keyword">
                  キーワード
                </label>
                <input
                  id="product-keyword"
                  className="auth-field__input"
                  type="search"
                  value={draftFilters.keyword}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      keyword: event.target.value
                    }))
                  }
                />
              </div>

              <div className="auth-field">
                <label className="auth-field__label" htmlFor="product-category">
                  カテゴリ
                </label>
                <select
                  id="product-category"
                  className="auth-field__input"
                  value={draftFilters.categoryId}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      categoryId: event.target.value
                    }))
                  }
                >
                  <option value="">すべて</option>
                  {categories.map((category) => (
                    <option
                      key={category.categoryId}
                      value={category.categoryId}
                    >
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="auth-field">
                <label className="auth-field__label" htmlFor="product-tag">
                  タグ
                </label>
                <select
                  id="product-tag"
                  className="auth-field__input"
                  value={draftFilters.tagId}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      tagId: event.target.value
                    }))
                  }
                >
                  <option value="">すべて</option>
                  {tags.map((tag) => (
                    <option key={tag.tagId} value={tag.tagId}>
                      {tag.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="auth-field">
                <label className="auth-field__label" htmlFor="product-status">
                  ステータス
                </label>
                <select
                  id="product-status"
                  className="auth-field__input"
                  value={draftFilters.status}
                  onChange={handleStatusChange}
                >
                  <option value="">すべて</option>
                  {PRODUCT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {PRODUCT_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="auth-field">
                <label
                  className="auth-field__label"
                  htmlFor="product-include-sold"
                >
                  販売済み
                </label>
                <select
                  id="product-include-sold"
                  className="auth-field__input"
                  value={
                    draftFilters.status === "sold" || draftFilters.includeSold
                      ? "true"
                      : "false"
                  }
                  disabled={draftFilters.status === "sold"}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      includeSold: event.target.value === "true"
                    }))
                  }
                >
                  <option value="true">含める</option>
                  <option value="false">含めない</option>
                </select>
              </div>

              <div className="auth-field">
                <label
                  className="auth-field__label"
                  htmlFor="product-custom-order-filter"
                >
                  特注
                </label>
                <select
                  id="product-custom-order-filter"
                  className="auth-field__input"
                  value={draftFilters.customOrder}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      customOrder: event.target.value as ProductFlagFilter
                    }))
                  }
                >
                  <option value="all">すべて</option>
                  <option value="only">特注のみ</option>
                  <option value="exclude">特注を含めない</option>
                </select>
              </div>

              <div className="auth-field">
                <label
                  className="auth-field__label"
                  htmlFor="product-limited-stock-filter"
                >
                  在庫限り
                </label>
                <select
                  id="product-limited-stock-filter"
                  className="auth-field__input"
                  value={draftFilters.limitedStock}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      limitedStock: event.target.value as ProductFlagFilter
                    }))
                  }
                >
                  <option value="all">すべて</option>
                  <option value="only">在庫限りのみ</option>
                  <option value="exclude">在庫限りを含めない</option>
                </select>
              </div>

              {draftFilters.status === "sold" ? (
                <p className="management-form__hint product-list-filters__note">
                  ※ステータスで販売済みを選ぶと「含める」固定になります。
                </p>
              ) : null}

              <div className="auth-field">
                <label className="auth-field__label" htmlFor="product-sort-by">
                  並び順
                </label>
                <select
                  id="product-sort-by"
                  className="auth-field__input"
                  value={draftFilters.sortBy}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      sortBy: event.target.value as ProductSortBy
                    }))
                  }
                >
                  <option value="updatedAt">更新日時</option>
                  <option value="createdAt">登録日時</option>
                  <option value="name">商品名</option>
                  <option value="price">価格</option>
                  <option value="productId">商品ID</option>
                </select>
              </div>

              <div className="auth-field">
                <label
                  className="auth-field__label"
                  htmlFor="product-sort-order"
                >
                  並び順方向
                </label>
                <select
                  id="product-sort-order"
                  className="auth-field__input"
                  value={draftFilters.sortOrder}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      sortOrder: event.target.value as SortOrder
                    }))
                  }
                >
                  <option value="desc">降順</option>
                  <option value="asc">昇順</option>
                </select>
              </div>

              <div className="auth-field">
                <label
                  className="auth-field__label"
                  htmlFor="product-page-size"
                >
                  表示件数
                </label>
                <select
                  id="product-page-size"
                  className="auth-field__input"
                  value={String(draftFilters.pageSize)}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      pageSize: Number(event.target.value)
                    }))
                  }
                >
                  {PAGE_SIZE_OPTIONS.some(
                    (option) => option === draftFilters.pageSize
                  ) ? null : (
                    <option value={draftFilters.pageSize}>
                      {draftFilters.pageSize}件
                    </option>
                  )}
                  {PAGE_SIZE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}件
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="management-form__actions">
              <button className="primary-button" type="submit">
                絞り込む
              </button>
              <button
                className="secondary-button"
                disabled={!hasActiveFilters}
                type="button"
                onClick={clearFilters}
              >
                条件をクリア
              </button>
            </div>
          </form>
        ) : null}
      </section>

      <section
        className="management-page__section"
        aria-labelledby="product-list-title"
      >
        <div className="management-page__section-header">
          <div>
            <h2
              id="product-list-title"
              className="management-page__section-title"
            >
              商品一覧
            </h2>
            <p className="management-page__section-summary">
              サムネイル、商品名、商品ID、ステータス、カテゴリ、更新日時を表示します。
            </p>
          </div>
          <p className="management-page__sync" role="status">
            {currentPage} / {lastPage}
          </p>
        </div>

        {isBulkPrintMode ? (
          <div
            ref={bulkPrintToolbarRef}
            className="management-card product-list-print-toolbar"
            style={{ top: bulkPrintToolbarStickyTop }}
          >
            <div>
              <h3 className="product-list-print-toolbar__title">
                まとめて印刷
              </h3>
              <p className="management-form__hint">
                A4縦向きに3列×10行（1面 横6.5cm×縦2.5cm）で印刷する商品を1〜30件選択してください。
              </p>
              <p className="product-list-print-toolbar__status" role="status">
                {selectedPrintCount} / {BULK_QR_PRINT_LIMIT}件選択中
              </p>
            </div>
            <div className="management-card__actions">
              <button
                className="primary-button"
                disabled={!canPrintSelectedProducts}
                type="button"
                onClick={handleBulkPrint}
              >
                選択したQRを印刷
              </button>
              <button
                className="secondary-button"
                disabled={selectedPrintCount === 0}
                type="button"
                onClick={clearBulkPrintSelection}
              >
                選択解除
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={stopBulkPrintMode}
              >
                終了
              </button>
            </div>
          </div>
        ) : null}

        {isBulkStatusMode ? (
          <div
            ref={bulkPrintToolbarRef}
            className="management-card product-list-print-toolbar product-list-status-toolbar"
            style={{ top: bulkPrintToolbarStickyTop }}
          >
            <div>
              <h3 className="product-list-print-toolbar__title">
                ステータス一括更新
              </h3>
              <p className="management-form__hint">
                変更先ステータスを選び、更新する商品を1〜
                {BULK_STATUS_UPDATE_LIMIT}件選択してください。
              </p>
              <div className="auth-field product-list-status-toolbar__target">
                <label
                  className="auth-field__label"
                  htmlFor="bulk-status-target"
                >
                  変更先ステータス
                </label>
                <select
                  id="bulk-status-target"
                  className="auth-field__input"
                  value={bulkStatusTarget}
                  onChange={(event) =>
                    setBulkStatusTarget(
                      event.target.value as ProductStatus | ""
                    )
                  }
                >
                  <option value="">選択してください</option>
                  {PRODUCT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {PRODUCT_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>
              <p className="product-list-print-toolbar__status" role="status">
                {selectedStatusCount}件選択中
              </p>
            </div>
            <div className="management-card__actions product-list-status-toolbar__actions">
              <button
                className="primary-button"
                disabled={isBulkStatusBusy}
                type="button"
                onClick={requestBulkStatusUpdate}
              >
                選択した商品を更新
              </button>
              <button
                className="secondary-button"
                disabled={totalCount === 0 || isBulkStatusBusy}
                type="button"
                onClick={selectAllStatusResults}
              >
                {selectAllStatusResultsMutation.isPending
                  ? "全件選択中..."
                  : "検索結果を全件選択"}
              </button>
              <button
                className="secondary-button"
                disabled={productItems.length === 0 || isBulkStatusBusy}
                type="button"
                onClick={selectAllVisibleStatusProducts}
              >
                表示中を全選択
              </button>
              <button
                className="secondary-button"
                disabled={selectedStatusCount === 0 || isBulkStatusBusy}
                type="button"
                onClick={clearBulkStatusSelection}
              >
                選択解除
              </button>
              <button
                className="secondary-button"
                disabled={isBulkStatusBusy}
                type="button"
                onClick={stopBulkStatusMode}
              >
                終了
              </button>
            </div>
          </div>
        ) : null}

        {productItems.length === 0 ? (
          <ScreenEmptyState message="条件に合う商品が見つかりませんでした。">
            <div className="management-form__actions">
              <button
                className="secondary-button"
                type="button"
                onClick={clearFilters}
              >
                条件をクリア
              </button>
              <Link className="primary-button button-link" to="/products/new">
                商品登録
              </Link>
            </div>
          </ScreenEmptyState>
        ) : (
          <>
            <div className="product-list-grid" role="list">
              {productItems.map((product) => {
                const isPrintSelected = selectedPrintProducts.some(
                  (item) => item.productId === product.productId
                );
                const isStatusSelected = selectedStatusProducts.some(
                  (item) => item.productId === product.productId
                );

                if (isSelectionMode) {
                  const isSelected = isBulkPrintMode
                    ? isPrintSelected
                    : isStatusSelected;
                  const isSelectDisabled = isBulkPrintMode
                    ? !isPrintSelected && !canSelectMorePrintProducts
                    : !isStatusSelected && !canSelectMoreStatusProducts;
                  const selectAriaLabel = isBulkPrintMode
                    ? `${product.name}を印刷対象に選択`
                    : `${product.name}をステータス更新対象に選択`;
                  const toggleSelection = isBulkPrintMode
                    ? togglePrintProduct
                    : toggleStatusProduct;

                  return (
                    <label
                      key={product.productId}
                      aria-labelledby={`product-name-${product.productId}`}
                      className={`product-list-card product-list-card--selectable${
                        isSelected ? " product-list-card--selected" : ""
                      }`}
                      role="listitem"
                    >
                      <span className="product-list-card__select">
                        <input
                          aria-label={selectAriaLabel}
                          checked={isSelected}
                          className="product-list-card__select-input"
                          disabled={isSelectDisabled}
                          type="checkbox"
                          onChange={(event) =>
                            toggleSelection(
                              product,
                              event.currentTarget.checked
                            )
                          }
                        />
                      </span>
                      <ProductListCardContent product={product} />
                    </label>
                  );
                }

                return (
                  <Link
                    key={product.productId}
                    aria-labelledby={`product-name-${product.productId}`}
                    className="product-list-card"
                    role="listitem"
                    to={`/products/${product.productId}`}
                  >
                    <ProductListCardContent product={product} />
                  </Link>
                );
              })}
            </div>

            <div className="product-list-pagination" aria-label="ページング">
              <button
                className="secondary-button"
                disabled={!canGoPrevious}
                type="button"
                onClick={() => movePage(currentPage - 1)}
              >
                前へ
              </button>
              <p className="product-list-pagination__status">
                {currentPage} / {lastPage}
              </p>
              <button
                className="secondary-button"
                disabled={!canGoNext}
                type="button"
                onClick={() => movePage(currentPage + 1)}
              >
                次へ
              </button>
            </div>
          </>
        )}
      </section>

      {selectedPrintProducts.length > 0 ? (
        <aside
          className="qr-print-sheet product-list-page__qr-print"
          aria-label="まとめて印刷用QRコード"
          role="list"
        >
          {selectedPrintProducts.map((product, index) => {
            const qrSvg = bulkPrintQrSvgs[product.productId];

            return (
              <article
                key={product.productId}
                className="qr-print-label"
                aria-label={`${product.productId} の印刷用QRコード ${index + 1}`}
                role="listitem"
              >
                <p className="qr-print-name">{product.name}</p>
                <p className="qr-print-id">{product.productId}</p>
                {qrSvg ? (
                  <div
                    className="qr-print-svg"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                ) : null}
              </article>
            );
          })}
        </aside>
      ) : null}

      {isBulkStatusConfirmOpen && bulkStatusTarget ? (
        <div className="app-dialog__backdrop" role="presentation">
          <section
            aria-labelledby="bulk-status-confirm-title"
            aria-modal="true"
            className="app-dialog"
            role="dialog"
          >
            <h2 id="bulk-status-confirm-title">ステータス一括更新確認</h2>
            <p className="app-dialog__summary">
              {`選択した${selectedStatusCount}件を「${PRODUCT_STATUS_LABELS[bulkStatusTarget]}」に更新します。よろしいですか？`}
            </p>
            {hasSoldRollbackSelection ? (
              <p className="app-dialog__summary">
                {BULK_STATUS_SOLD_ROLLBACK_WARNING}
              </p>
            ) : null}
            <div className="app-dialog__actions">
              <button
                className="secondary-button"
                disabled={bulkStatusMutation.isPending}
                type="button"
                onClick={() => setIsBulkStatusConfirmOpen(false)}
              >
                キャンセル
              </button>
              <button
                className="primary-button"
                disabled={bulkStatusMutation.isPending}
                type="button"
                onClick={handleBulkStatusConfirm}
              >
                更新する
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
