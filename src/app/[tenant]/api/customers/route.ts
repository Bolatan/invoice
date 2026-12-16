import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import Customer from '@/models/Customer';
import { getOrganizationBySlug } from '@/lib/tenant';
import { customerSchema } from '@/lib/customer-schema';

type Context = { params: Promise<{ tenant: string }> };

function duplicateKey(error: unknown) {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 11000) return null;
  const pattern = 'keyPattern' in error && typeof error.keyPattern === 'object' && error.keyPattern !== null
    ? error.keyPattern as Record<string, unknown> : {};
  return pattern;
}

function logDatabaseFailure(action: string, error: unknown) {
  // Do not log the input customer details or MongoDB duplicate key values.
  console.error(action, {
    name: error instanceof Error ? error.name : 'UnknownError',
    code: typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined,
  });
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const customers = await Customer.find({ organizationId: organization._id }).sort({ createdAt: -1 });
    return NextResponse.json(customers);
  } catch (error) {
    logDatabaseFailure('Failed to fetch customers', error);
    return NextResponse.json({ error: 'Unable to load customers. Please try again.' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  const parsed = customerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({
      error: issue?.message || 'Invalid customer details',
      field: issue?.path[0],
    }, { status: 400 });
  }

  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const data = parsed.data;
    // An existing tenant customer should be reused rather than duplicated,
    // including older records that stored email addresses with mixed casing.
    const escapedEmail = data.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existing = await Customer.exists({
      organizationId: organization._id,
      email: { $regex: `^${escapedEmail}$`, $options: 'i' },
    });
    if (existing) {
      return NextResponse.json({ error: 'A customer with this email already exists. Please use the existing customer or enter a different email address.', field: 'email' }, { status: 409 });
    }

    try {
      // Only validated customer fields are persisted; the tenant comes from the URL.
      const customer = await Customer.create({ ...data, organizationId: organization._id });
      return NextResponse.json(customer, { status: 201 });
    } catch (error) {
      const pattern = duplicateKey(error);
      if (pattern) {
        if ('email' in pattern) {
          // The old single-tenant schema created a unique email_1 index.
          // Distinguish that stale database constraint from a tenant duplicate.
          const sameTenant = await Customer.exists({
            organizationId: organization._id,
            email: { $regex: `^${escapedEmail}$`, $options: 'i' },
          });
          if (!sameTenant && Object.keys(pattern).length === 1) {
            return NextResponse.json({
              error: 'Customer registration is blocked by a legacy email index. Please contact your administrator to update the customer indexes.',
            }, { status: 409 });
          }
          return NextResponse.json({ error: 'A customer with this email already exists. Please use the existing customer or enter a different email address.', field: 'email' }, { status: 409 });
        }
        return NextResponse.json({ error: 'A database uniqueness constraint prevents this customer from being created. Please contact your administrator.' }, { status: 409 });
      }
      if (error instanceof mongoose.Error.ValidationError) {
        return NextResponse.json({ error: 'Please check the customer details and try again.' }, { status: 400 });
      }
      throw error;
    }
  } catch (error) {
    logDatabaseFailure('Failed to save customer', error);
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 13) {
      return NextResponse.json({ error: 'The database account does not have permission to save customers. Please contact your administrator.' }, { status: 503 });
    }
    if (code === 121) {
      return NextResponse.json({ error: 'A database validation rule rejected the customer. Please contact your administrator.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Unable to save the customer. Please try again or contact your administrator.' }, { status: 500 });
  }
}
