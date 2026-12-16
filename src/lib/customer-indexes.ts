interface CustomerIndex {
  name?: string;
  key: Record<string, unknown>;
  unique?: boolean;
  sparse?: boolean;
  partialFilterExpression?: unknown;
  collation?: unknown;
}

interface CustomerIndexCollection {
  indexes(): Promise<CustomerIndex[]>;
  createIndex(key: { organizationId: 1; email: 1 }, options: { unique: true; name: string }): Promise<string>;
  dropIndex(name: string): Promise<unknown>;
}

function isUnfiltered(index: CustomerIndex) {
  return index.unique === true && !index.sparse && !index.partialFilterExpression && !index.collation;
}

function isLegacyEmailIndex(index: CustomerIndex) {
  return index.name === "email_1" && Object.keys(index.key).length === 1 &&
    index.key.email === 1 && isUnfiltered(index);
}

function isTenantEmailIndex(index: CustomerIndex) {
  return Object.keys(index.key).join(",") === "organizationId,email" &&
    index.key.organizationId === 1 && index.key.email === 1 && isUnfiltered(index);
}

// The old customer model used a global unique email_1 index. MongoDB does
// not delete indexes when they are removed from Mongoose schema definitions.
// Keep this migration explicit, never run a schema change from a public API.
export async function migrateCustomerEmailIndex(collection: CustomerIndexCollection, apply = false) {
  const indexes = await collection.indexes();
  const legacy = indexes.find(isLegacyEmailIndex);
  const scoped = indexes.find(isTenantEmailIndex);

  if (!legacy) {
    return { legacyFound: false, scopedFound: !!scoped, applied: false };
  }
  if (!apply) {
    return { legacyFound: true, scopedFound: !!scoped, applied: false };
  }

  // Create and verify the new uniqueness constraint before removing the old
  // one. A failed index build must leave the existing index untouched.
  if (!scoped) {
    await collection.createIndex({ organizationId: 1, email: 1 }, {
      unique: true,
      name: "organizationId_1_email_1",
    });
  }
  const verified = await collection.indexes();
  if (!verified.some(isTenantEmailIndex)) {
    throw new Error("The tenant email index could not be verified; no legacy index was removed.");
  }
  if (verified.some(isLegacyEmailIndex)) {
    await collection.dropIndex("email_1");
  }
  return { legacyFound: true, scopedFound: true, applied: true };
}
