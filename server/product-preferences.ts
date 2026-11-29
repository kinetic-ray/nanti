import { z } from 'zod';
import { maxProductPreferences, productPreferenceIds } from '../shared/product-preferences.js';

const preference = z.enum(productPreferenceIds);
export const productPreferenceInput = z.strictObject({
  selected: z.array(preference).max(maxProductPreferences),
  primary: preference.exclude(['unsure']).nullable(),
}).refine(({ selected, primary }) => {
  if (new Set(selected).size !== selected.length) return false;
  if (selected.includes('unsure')) return selected.length === 1 && primary === null;
  if (selected.length === 0) return primary === null;
  return primary !== null && selected.includes(primary);
}, { message: 'Choose distinct product preferences and a primary preference from your selection.' });
