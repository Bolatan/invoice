import { NextResponse } from "next/server";
import { getOrganizationBySlug } from "@/lib/tenant";
import { getTaxConfig } from "@/lib/tax-settings";
import { taxConfigSchema } from "@/lib/tax";
import TaxSetting from "@/models/TaxSetting";

type Context = { params: Promise<{ tenant: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    return NextResponse.json(await getTaxConfig(organization._id));
  } catch {
    return NextResponse.json({ error: "Unable to load tax settings" }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: Context) {
  const parsed = taxConfigSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid tax settings" }, { status: 400 });
  }
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    await TaxSetting.findOneAndUpdate(
      { organizationId: organization._id },
      { $set: parsed.data, $setOnInsert: { organizationId: organization._id } },
      { upsert: true, new: true, runValidators: true },
    );
    return NextResponse.json(parsed.data);
  } catch {
    return NextResponse.json({ error: "Unable to save tax settings. Please try again." }, { status: 500 });
  }
}
