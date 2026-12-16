import mongoose, { Schema, type Document } from "mongoose";
import type { TaxMode } from "@/lib/tax";

interface ITaxSetting extends Document {
  organizationId: mongoose.Types.ObjectId;
  taxMode: TaxMode;
  taxValue: number;
}

const TaxSettingSchema = new Schema<ITaxSetting>({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, unique: true },
  taxMode: { type: String, enum: ["percentage", "fixed"], required: true },
  taxValue: { type: Number, min: 0, required: true },
}, { timestamps: true });

export default (mongoose.models.TaxSetting as mongoose.Model<ITaxSetting> | undefined) ||
  mongoose.model<ITaxSetting>("TaxSetting", TaxSettingSchema);
