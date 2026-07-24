import type {
  TravelPlaceCategory,
  TravelVisibility,
} from "@/lib/types";

export const TRAVEL_PLACE_CATEGORIES: Array<{
  value: TravelPlaceCategory;
  label: string;
}> = [
  { value: "food", label: "맛집" },
  { value: "coffee", label: "카페" },
  { value: "bar", label: "술집" },
  { value: "culture", label: "문화" },
  { value: "nature", label: "자연" },
  { value: "shopping", label: "쇼핑" },
  { value: "stay", label: "숙소" },
  { value: "other", label: "기타" },
];

export const TRAVEL_VISIBILITY_OPTIONS: Array<{
  value: TravelVisibility;
  label: string;
}> = [
  { value: "public", label: "공개 · 친구에게 표시" },
  { value: "private", label: "비공개 · 나만 보기" },
];

export const TRAVEL_IMPORT_DECISIONS = [
  { value: "create", label: "신규 등록" },
  { value: "merge", label: "기존 장소에 추가" },
  { value: "skip", label: "건너뛰기" },
] as const;
