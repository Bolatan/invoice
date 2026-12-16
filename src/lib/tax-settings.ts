import type { Types } from "mongoose";
import TaxSetting from "@/models/TaxSetting";
import { DEFAULT_TAX_CONFIG, taxConfigSchema, type TaxConfig } from "@/lib/tax";

export async function getTaxConfig(organizationId: Types.ObjectId): Promise<TaxConfig> {
  const setting = await TaxSetting.findOne({ organizationId });
  // No automatic assumption about the tax a business should charge.
  if (!setting) return { ...DEFAULT_TAX_CONFIG };
  return taxConfigSchema.parse({ taxMode: setting.taxMode, taxValue: setting.taxValue });
}
