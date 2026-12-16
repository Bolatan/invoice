import mongoose from 'mongoose';
import { migrateCustomerEmailIndex } from '../src/lib/customer-indexes.ts';

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('Set MONGODB_URI to the invoice application database.');
  process.exitCode = 1;
} else {
  try {
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
    const collection = mongoose.connection.db.collection('customers');
    const apply = process.argv.includes('--apply');
    const result = await migrateCustomerEmailIndex(collection, apply);
    if (result.applied) {
      console.log('Customer email index migration completed. The tenant-specific unique index is active.');
    } else if (result.legacyFound) {
      console.log('Legacy unique email_1 index detected. No changes made. Rerun with --apply after confirming the database belongs to this invoice application.');
    } else {
      console.log('No matching legacy unique email_1 index was found. No changes made.');
    }
  } catch (error) {
    // Do not print connection strings or duplicate-key values.
    console.error('Customer index migration failed:', error instanceof Error ? error.name : 'UnknownError',
      typeof error === 'object' && error !== null && 'code' in error ? error.code : '');
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
