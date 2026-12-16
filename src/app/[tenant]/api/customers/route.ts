import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import Customer from '@/models/Customer';
import { getOrganizationBySlug } from '@/lib/tenant';
import { customerSchema } from '@/lib/customer-schema';
import { migrateCustomerEmailIndex } from '@/lib/customer-indexes';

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

async function saveCustomer(request: Request, { params }: Context, editing: boolean) {
  const body = await request.json().catch(() => null);
  const parsed = customerSchema.safeParse(body);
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
    let customerScope: { _id: string; organizationId: typeof organization._id } | undefined;
    if (editing) {
      if (typeof body?.id !== 'string' || !/^[a-f\d]{24}$/i.test(body.id)) {
        return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
      }
      customerScope = { _id: body.id, organizationId: organization._id };
      if (!await Customer.exists(customerScope)) {
        return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
      }
    }

    // An existing tenant customer should be reused rather than duplicated,
    // including older records that stored email addresses with mixed casing.
    const escapedEmail = data.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existingQuery = {
      organizationId: organization._id,
      email: { $regex: `^${escapedEmail}$`, $options: 'i' },
      ...(customerScope ? { _id: { $ne: customerScope._id } } : {}),
    };
    const duplicateEmailResponse = () => NextResponse.json({
      error: 'A customer with this email already exists. Please use the existing customer or enter a different email address.',
      field: 'email',
    }, { status: 409 });
    const legacyIndexResponse = (message: string, status = 409) => NextResponse.json({
      error: message,
      code: 'LEGACY_CUSTOMER_EMAIL_INDEX',
    }, { status });

    if (await Customer.exists(existingQuery)) {
      return duplicateEmailResponse();
    }

    // Retry once, and only after a confirmed legacy single-field email
    // uniqueness conflict. Ordinary validation and database failures are not retried.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (customerScope) {
          // Keep the same customer ID, and change only editable fields.
          const customer = await Customer.findOneAndUpdate(customerScope, { $set: data }, {
            new: true,
            runValidators: true,
          });
          if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
          return NextResponse.json(customer);
        }
        const customer = await Customer.create({ ...data, organizationId: organization._id });
        return NextResponse.json(customer, { status: 201 });
      } catch (error) {
        const pattern = duplicateKey(error);
        if (pattern) {
          if ('email' in pattern) {
            const sameTenant = await Customer.exists(existingQuery);
            if (sameTenant || 'organizationId' in pattern) return duplicateEmailResponse();

            const legacyConflict = Object.keys(pattern).length === 1 && pattern.email === 1;
            if (legacyConflict && attempt === 0 && process.env.CUSTOMER_EMAIL_INDEX_AUTO_REPAIR !== 'false') {
              try {
                // The migration verifies the exact old index, creates the
                // compound unique constraint first, and never touches records.
                const repaired = await migrateCustomerEmailIndex(Customer.collection, true);
                if (repaired.scopedFound) continue;
              } catch (migrationError) {
                logDatabaseFailure('Legacy customer email index migration failed', migrationError);
                return legacyIndexResponse('The legacy customer email index could not be repaired automatically. Verify the database user can inspect, create and drop indexes, or run the documented migration.', 503);
              }
            }
            return legacyIndexResponse('Customer registration is blocked by an email uniqueness index that could not be safely repaired. Please contact your administrator to inspect the customer indexes.');
          }
          return NextResponse.json({ error: 'A database uniqueness constraint prevents this customer from being created. Please contact your administrator.' }, { status: 409 });
        }
        if (error instanceof mongoose.Error.ValidationError) {
          return NextResponse.json({ error: 'Please check the customer details and try again.' }, { status: 400 });
        }
        throw error;
      }
    }
    return legacyIndexResponse('Unable to retry customer registration after the index repair. Please try again.');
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

export async function POST(request: Request, context: Context) {
  return saveCustomer(request, context, false);
}

export async function PUT(request: Request, context: Context) {
  return saveCustomer(request, context, true);
}
