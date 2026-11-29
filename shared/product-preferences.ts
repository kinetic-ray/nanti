export const productPreferenceIds = [
  'design', 'features', 'comfort', 'quality', 'brand', 'price', 'reviews',
  'specifications', 'dimensions', 'materials', 'fit', 'unsure',
] as const;

export type ProductPreferenceId = typeof productPreferenceIds[number];
export type ConcreteProductPreference = Exclude<ProductPreferenceId, 'unsure'>;
export type ProductPreferences = {
  selected: ProductPreferenceId[];
  primary: ConcreteProductPreference | null;
};

export const maxProductPreferences = 7;

const generic = ['design', 'features', 'comfort', 'quality', 'brand', 'price', 'reviews'] as const;
const categoryOptions = {
  helmets: ['design', 'comfort', 'features', 'quality', 'brand', 'price', 'reviews'],
  electronics: ['specifications', 'features', 'design', 'quality', 'brand', 'price', 'reviews'],
  furniture: ['design', 'comfort', 'dimensions', 'materials', 'quality', 'price', 'reviews'],
  footwear: ['design', 'comfort', 'fit', 'quality', 'brand', 'price', 'reviews'],
} as const satisfies Record<string, readonly ConcreteProductPreference[]>;

export type ProductPreferenceCategory = keyof typeof categoryOptions;

const catalogCategories = new Map<string, ProductPreferenceCategory>([
  ['helmet', 'helmets'], ['helmets', 'helmets'], ['helm', 'helmets'],
  ['electronics', 'electronics'], ['elektronik', 'electronics'], ['headphones', 'electronics'],
  ['furniture', 'furniture'], ['furnitur', 'furniture'], ['mebel', 'furniture'],
  ['footwear', 'footwear'], ['sneakers', 'footwear'], ['shoes', 'footwear'], ['sepatu', 'footwear'],
]);

export function normalizePreferenceCategory(category?: string) {
  return catalogCategories.get(category?.trim().toLowerCase() ?? '');
}

export function preferenceOptions(category?: ProductPreferenceCategory): ProductPreferenceId[] {
  return [...(category ? categoryOptions[category] : generic), 'unsure'];
}
