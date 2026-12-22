export interface CategoryData {
  category: string;
  amount: number;
  /** Share of the slices; null for revenue and net refunds, which have no slice. */
  percentage: number | null;
  color: string;
}

export interface PieData {
  legend: Array<CategoryData>;
  slices: Array<CategoryData>;
}
