import { NextResponse } from 'next/server';
import dbConnect from '@/lib/db';
import Expense from '@/models/Expense';
import { getPaymentActivity } from '@/lib/payment-queries';
import { sumPaymentActivity } from '@/lib/payment-activity';
import { getOrganizationBySlug } from '@/lib/tenant';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenant: string }> }
) {
  try {
    await dbConnect();
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const organizationId = organization._id;

    // Revenue vs Expenses for the last 6 months
    const chartData = [];
    const paymentActivity = await getPaymentActivity(organizationId);
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const monthStart = new Date(d.getFullYear(), d.getMonth(), 1);
      const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 1);
      const monthlyRevenue = sumPaymentActivity(paymentActivity, monthStart, monthEnd);

      const monthlyExpenses = await Expense.aggregate([
        { $match: { organizationId, date: { $gte: monthStart, $lt: monthEnd } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);

      chartData.push({
        name: d.toLocaleString('default', { month: 'short' }),
        revenue: monthlyRevenue,
        expenses: monthlyExpenses[0]?.total || 0,
      });
    }

    // Revenue by Category (simplified using Expense categories for now, or you might want something else)
    const categoryData = await Expense.aggregate([
      { $match: { organizationId } },
      { $group: { _id: '$category', value: { $sum: '$amount' } } },
      { $project: { name: '$_id', value: 1, _id: 0 } }
    ]);

    return NextResponse.json({ chartData, categoryData });
  } catch (error) {
    console.error('Failed to generate reports', error);
    return NextResponse.json({ error: 'Failed to generate reports' }, { status: 500 });
  }
}
