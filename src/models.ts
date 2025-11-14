export interface Dish {
  id: number;
  name: string;
  description: string | null;
  selected: boolean;
  generationStatus: 'idle' | 'loading' | 'success' | 'error';
  imageUrl: string | null;
}

export interface Category {
  name: string;
  items: Dish[];
}

export interface ParsedMenu {
  categories: Category[];
}
