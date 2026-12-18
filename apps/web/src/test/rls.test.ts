import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const testUrl = process.env.SUPABASE_TEST_URL;
const testAnonKey = process.env.SUPABASE_TEST_ANON_KEY;
const testServiceRoleKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;

const hasRlsEnv = Boolean(testUrl && testAnonKey && testServiceRoleKey);

interface TestUserContext {
  id: string;
  email: string;
  client: SupabaseClient;
  ephemeral: boolean;
}

const MINIMAL_PDF_BYTES = new TextEncoder().encode(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
);

async function setupTestUser(
  adminClient: SupabaseClient,
  label: 'A' | 'B',
  providedEmail?: string,
  providedPassword?: string,
): Promise<TestUserContext> {
  const useProvided = Boolean(providedEmail && providedPassword);
  const email =
    providedEmail && providedPassword
      ? providedEmail
      : `rls-${label.toLowerCase()}-${crypto.randomUUID()}@documind-test.invalid`;
  const password = providedPassword || `RlsTest!${crypto.randomUUID()}`;
  const fullName = `RLS User ${label}`;

  let ephemeral = !useProvided;
  if (ephemeral) {
    const created = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (created.error || !created.data.user) {
      throw new Error(
        `Failed to create ephemeral test user ${label}: ${created.error?.message ?? 'unknown error'}`,
      );
    }
  }

  const client = createClient(testUrl!, testAnonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error || !signedIn.data.user) {
    throw new Error(
      `Failed to sign in test user ${label}: ${signedIn.error?.message ?? 'unknown error'}`,
    );
  }

  return {
    id: signedIn.data.user.id,
    email,
    client,
    ephemeral,
  };
}

describe.skipIf(!hasRlsEnv)('Supabase RLS & Storage isolation (live integration)', () => {
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  let userA: TestUserContext;
  let userB: TestUserContext;

  const createdDocumentIds: string[] = [];
  const createdConversationIds: string[] = [];
  const createdUsageRecordIds: string[] = [];
  const createdStoragePaths: string[] = [];

  beforeAll(async () => {
    adminClient = createClient(testUrl!, testServiceRoleKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    anonClient = createClient(testUrl!, testAnonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    userA = await setupTestUser(
      adminClient,
      'A',
      process.env.TEST_USER_A_EMAIL,
      process.env.TEST_USER_A_PASSWORD,
    );
    userB = await setupTestUser(
      adminClient,
      'B',
      process.env.TEST_USER_B_EMAIL,
      process.env.TEST_USER_B_PASSWORD,
    );
  });

  afterAll(async () => {
    if (!hasRlsEnv) return;

    if (createdStoragePaths.length > 0) {
      await adminClient.storage.from('documents').remove(createdStoragePaths);
    }
    if (createdConversationIds.length > 0) {
      await adminClient.from('conversations').delete().in('id', createdConversationIds);
    }
    if (createdDocumentIds.length > 0) {
      await adminClient.from('documents').delete().in('id', createdDocumentIds);
    }
    if (createdUsageRecordIds.length > 0) {
      await adminClient.from('usage_records').delete().in('id', createdUsageRecordIds);
    }

    await userA?.client.auth.signOut();
    await userB?.client.auth.signOut();

    if (userA?.ephemeral) {
      await adminClient.auth.admin.deleteUser(userA.id);
    }
    if (userB?.ephemeral) {
      await adminClient.auth.admin.deleteUser(userB.id);
    }
  });

  it('auto-provisions profiles via handle_new_user trigger and blocks cross-user/anon/immutable tampering', async () => {
    const profileA = await userA.client
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', userA.id)
      .single();

    expect(profileA.error).toBeNull();
    expect(profileA.data?.id).toBe(userA.id);
    expect(profileA.data?.email).toBe(userA.email);

    const profileB = await userB.client
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', userB.id)
      .single();

    expect(profileB.error).toBeNull();
    expect(profileB.data?.id).toBe(userB.id);

    const crossRead = await userB.client
      .from('profiles')
      .select('id, email')
      .eq('id', userA.id);
    expect(crossRead.data ?? []).toHaveLength(0);

    const crossUpdate = await userB.client
      .from('profiles')
      .update({ full_name: 'Hacked by B' })
      .eq('id', userA.id)
      .select('id');
    expect(crossUpdate.data ?? []).toHaveLength(0);

    const emailTamper = await userA.client
      .from('profiles')
      .update({ email: 'attacker@example.com' })
      .eq('id', userA.id);
    expect(emailTamper.error).not.toBeNull();

    const anonRead = await anonClient.from('profiles').select('id').eq('id', userA.id);
    expect(anonRead.error).not.toBeNull();
  });

  it('enforces document ownership, blocks user_id spoofing, and isolates nested document_chunks', async () => {
    const docId = crypto.randomUUID();
    const storagePath = `${userA.id}/${docId}/rls-test.pdf`;
    createdDocumentIds.push(docId);

    const insertA = await userA.client
      .from('documents')
      .insert({
        id: docId,
        user_id: userA.id,
        name: 'rls-test.pdf',
        mime_type: 'application/pdf',
        size_bytes: 1024,
        page_count: 1,
        storage_path: storagePath,
      })
      .select('id')
      .single();
    expect(insertA.error).toBeNull();

    // Spoof user_id on INSERT
    const spoofDocId = crypto.randomUUID();
    const spoofInsert = await userB.client.from('documents').insert({
      id: spoofDocId,
      user_id: userA.id,
      name: 'spoof.pdf',
      mime_type: 'application/pdf',
      size_bytes: 512,
      page_count: 1,
      storage_path: `${userA.id}/${spoofDocId}/spoof.pdf`,
    });
    expect(spoofInsert.error).not.toBeNull();

    // Cross-user read / update / delete denial
    const readByB = await userB.client.from('documents').select('id').eq('id', docId);
    expect(readByB.error).toBeNull();
    expect(readByB.data).toHaveLength(0);

    const updateByB = await userB.client
      .from('documents')
      .update({ name: 'tampered.pdf' })
      .eq('id', docId)
      .select('id');
    expect(updateByB.data ?? []).toHaveLength(0);

    const deleteByB = await userB.client
      .from('documents')
      .delete()
      .eq('id', docId)
      .select('id');
    expect(deleteByB.data ?? []).toHaveLength(0);

    // Owner cannot reassign user_id on UPDATE
    const reassignOwner = await userA.client
      .from('documents')
      .update({ user_id: userB.id })
      .eq('id', docId);
    expect(reassignOwner.error).not.toBeNull();

    // Nested document_chunks ownership
    const chunkA = await userA.client
      .from('document_chunks')
      .insert({
        document_id: docId,
        user_id: userA.id,
        page_number: 1,
        chunk_index: 0,
        content: 'Confidential tenant A chunk.',
      })
      .select('id')
      .single();
    expect(chunkA.error).toBeNull();

    const chunkReadByB = await userB.client
      .from('document_chunks')
      .select('id')
      .eq('document_id', docId);
    expect(chunkReadByB.error).toBeNull();
    expect(chunkReadByB.data).toHaveLength(0);

    // User B supplies own user_id but references User A's document_id
    const nestedSpoofInsert = await userB.client.from('document_chunks').insert({
      document_id: docId,
      user_id: userB.id,
      page_number: 1,
      chunk_index: 1,
      content: 'Nested cross-tenant injection',
    });
    expect(nestedSpoofInsert.error).not.toBeNull();
  });

  it('enforces conversation ownership and nested messages isolation', async () => {
    const docId = crypto.randomUUID();
    createdDocumentIds.push(docId);

    const docInsert = await userA.client.from('documents').insert({
      id: docId,
      user_id: userA.id,
      name: 'chat-doc.pdf',
      mime_type: 'application/pdf',
      size_bytes: 2048,
      page_count: 2,
      storage_path: `${userA.id}/${docId}/chat-doc.pdf`,
    });
    expect(docInsert.error).toBeNull();

    const convId = crypto.randomUUID();
    createdConversationIds.push(convId);

    const convInsertA = await userA.client
      .from('conversations')
      .insert({
        id: convId,
        user_id: userA.id,
        document_id: docId,
        title: 'Tenant A Thread',
      })
      .select('id')
      .single();
    expect(convInsertA.error).toBeNull();

    // User B cannot attach a conversation to User A's document_id
    const convCrossDocByB = await userB.client.from('conversations').insert({
      user_id: userB.id,
      document_id: docId,
      title: 'Cross-tenant doc link',
    });
    expect(convCrossDocByB.error).not.toBeNull();

    // User B cannot read User A's conversation
    const convReadByB = await userB.client.from('conversations').select('id').eq('id', convId);
    expect(convReadByB.error).toBeNull();
    expect(convReadByB.data).toHaveLength(0);

    // Nested messages ownership
    const msgInsertA = await userA.client
      .from('messages')
      .insert({
        conversation_id: convId,
        user_id: userA.id,
        role: 'user',
        content: 'What is in section 2?',
        sources: [{ document_id: docId, page_number: 2 }],
      })
      .select('id')
      .single();
    expect(msgInsertA.error).toBeNull();

    const msgReadByB = await userB.client
      .from('messages')
      .select('id')
      .eq('conversation_id', convId);
    expect(msgReadByB.error).toBeNull();
    expect(msgReadByB.data).toHaveLength(0);

    // User B supplies own user_id but targets User A's conversation_id
    const msgSpoofInsert = await userB.client.from('messages').insert({
      conversation_id: convId,
      user_id: userB.id,
      role: 'user',
      content: 'Injected into Tenant A conversation',
    });
    expect(msgSpoofInsert.error).not.toBeNull();
  });

  it('enforces usage_records as read-only for owner and blocks all client writes', async () => {
    const usageInsertAdmin = await adminClient
      .from('usage_records')
      .insert({
        user_id: userA.id,
        action_type: 'ai_chat',
        quantity: 5,
      })
      .select('id')
      .single();

    expect(usageInsertAdmin.error).toBeNull();
    const usageId = usageInsertAdmin.data!.id as string;
    createdUsageRecordIds.push(usageId);

    const readByA = await userA.client
      .from('usage_records')
      .select('id, action_type, quantity')
      .eq('id', usageId);
    expect(readByA.error).toBeNull();
    expect(readByA.data).toHaveLength(1);

    const readByB = await userB.client.from('usage_records').select('id').eq('id', usageId);
    expect(readByB.error).toBeNull();
    expect(readByB.data).toHaveLength(0);

    const clientInsertA = await userA.client.from('usage_records').insert({
      user_id: userA.id,
      action_type: 'ai_chat',
      quantity: 1,
    });
    expect(clientInsertA.error).not.toBeNull();

    const clientUpdateA = await userA.client
      .from('usage_records')
      .update({ quantity: 1 })
      .eq('id', usageId);
    expect(clientUpdateA.error).not.toBeNull();

    const clientDeleteA = await userA.client.from('usage_records').delete().eq('id', usageId);
    expect(clientDeleteA.error).not.toBeNull();

    const anonInsert = await anonClient.from('usage_records').insert({
      user_id: userA.id,
      action_type: 'ai_chat',
      quantity: 1,
    });
    expect(anonInsert.error).not.toBeNull();
  });

  it('locks private documents storage bucket against cross-user, anon, folder-depth, and traversal access', async () => {
    const docId = crypto.randomUUID();
    const validPath = `${userA.id}/${docId}/private-test.pdf`;
    createdStoragePaths.push(validPath);

    const uploadA = await userA.client.storage
      .from('documents')
      .upload(validPath, MINIMAL_PDF_BYTES, {
        contentType: 'application/pdf',
        upsert: false,
      });
    expect(uploadA.error).toBeNull();

    // Cross-user read / signed URL / overwrite / delete denial
    const downloadByB = await userB.client.storage.from('documents').download(validPath);
    expect(downloadByB.error).not.toBeNull();

    const signedByB = await userB.client.storage.from('documents').createSignedUrl(validPath, 60);
    expect(signedByB.error).not.toBeNull();

    const uploadIntoAByB = await userB.client.storage
      .from('documents')
      .upload(`${userA.id}/${docId}/cross-tenant.pdf`, MINIMAL_PDF_BYTES, {
        contentType: 'application/pdf',
      });
    expect(uploadIntoAByB.error).not.toBeNull();

    // Unauthenticated anon download denial & public URL not readable
    const downloadByAnon = await anonClient.storage.from('documents').download(validPath);
    expect(downloadByAnon.error).not.toBeNull();

    const { data: publicUrlData } = anonClient.storage.from('documents').getPublicUrl(validPath);
    const publicResp = await fetch(publicUrlData.publicUrl);
    expect(publicResp.ok).toBe(false);

    // Folder-depth & path-traversal bypass denials even for authenticated User A
    const extraDepthUpload = await userA.client.storage
      .from('documents')
      .upload(`${userA.id}/${docId}/nested/extra.pdf`, MINIMAL_PDF_BYTES, {
        contentType: 'application/pdf',
      });
    expect(extraDepthUpload.error).not.toBeNull();

    const traversalUpload = await userA.client.storage
      .from('documents')
      .upload(`${userA.id}/../${userB.id}/traversal.pdf`, MINIMAL_PDF_BYTES, {
        contentType: 'application/pdf',
      });
    expect(traversalUpload.error).not.toBeNull();
  });
});
