export const PRODUCT_FACT_MAX_LENGTH = 500;
export const PRODUCT_FACT_FIELDS = {
  components: "포함 구성·중량",
  storage: "보관 방법",
  dispatch: "출고 안내 (일반 소요기간)",
  useBy: "소비기한 안내",
  allergens: "알레르기 안내",
  precautions: "섭취·사용 시 주의사항",
  model: "모델명·규격",
  materials: "재질",
  care: "사용·관리 방법",
  certification: "해당 인증",
  warranty: "품질보증·A/S",
} as const;

export type ProductFactKey = keyof typeof PRODUCT_FACT_FIELDS;
export type ProductFactKind = keyof typeof PRODUCT_FACT_KIND_LABELS;
export const PRODUCT_FACT_KIND_LABELS = { food: "식품", goods: "생활용품", other: "기타" } as const;
const fieldsByKind: Record<ProductFactKind, readonly ProductFactKey[]> = {
  food: ["components", "storage", "useBy", "allergens", "precautions", "dispatch"],
  goods: ["components", "model", "materials", "care", "certification", "warranty", "precautions"],
  other: ["components", "precautions", "warranty"],
};
const checklistByKind: Record<ProductFactKind, readonly ProductFactKey[]> = {
  food: ["components", "storage", "useBy", "allergens"],
  goods: ["components", "model", "materials", "warranty"],
  other: ["components"],
};

export type ProductFacts = { kind: ProductFactKind; values: Partial<Record<ProductFactKey, string>> };
export const fieldsForProductFacts = (kind: ProductFactKind) => fieldsByKind[kind];
export const missingProductFacts = ({kind, values}: ProductFacts) =>
  checklistByKind[kind].filter(key => !values[key]?.trim()).map(key => PRODUCT_FACT_FIELDS[key]);

export function suggestedProductFactKind(category: string, site: string): ProductFactKind {
  if (site === "sanjipick" || /^식품/.test(category)) return "food";
  return /생활|주방|가전|리빙/.test(category) ? "goods" : "other";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
export function parseProductFacts(input: unknown): { value: ProductFacts | null; error?: string } {
  // Missing (handled by callers) preserves old clients; explicit null clears.
  if (input == null) return { value: null };
  if (!isRecord(input) || !isRecord(input.values) ||
      (input.kind !== "food" && input.kind !== "goods" && input.kind !== "other")) {
    return { value: null, error: "상품정보 유형 또는 형식이 올바르지 않습니다." };
  }
  const { kind, values } = input;
  const clean: ProductFacts["values"] = {};
  for (const key of fieldsByKind[kind]) {
    if (!Object.hasOwn(values, key)) continue;
    const value = values[key];
    if (typeof value !== "string" || value.length > PRODUCT_FACT_MAX_LENGTH || value.includes("\0")) {
      return { value: null, error: PRODUCT_FACT_FIELDS[key] + ": " + PRODUCT_FACT_MAX_LENGTH + "자 이내로 입력해주세요." };
    }
    if (value.trim()) clean[key] = value.trim();
  }
  return { value: { kind, values: clean } };
}

export function productFactRows(input: unknown) {
  const { value } = parseProductFacts(input);
  return value ? fieldsByKind[value.kind].flatMap(key => {
    const text = value.values[key];
    return text ? [{ key, label: PRODUCT_FACT_FIELDS[key], text }] : [];
  }) : [];
}
