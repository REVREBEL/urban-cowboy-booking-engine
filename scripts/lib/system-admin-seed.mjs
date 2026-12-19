import { randomUUID } from 'node:crypto';
export function seedEmails(value = '') {
  const emails = [...new Set(value.split(',').map(v=>v.trim().toLowerCase()).filter(Boolean))];
  if (emails.some(e=>e.length>254 || !/^[a-z0-9._%+\-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e))) throw new Error('Invalid SYSTEM_ADMIN_SEED_EMAILS');
  return emails;
}
export function seedSql(email) {
  if (seedEmails(email).length !== 1 || seedEmails(email)[0] !== email) throw new Error('Invalid seed email');
  const id = randomUUID(), auditId = randomUUID();
  const escaped = email.replace(/'/g, "''");
  const metaJson = JSON.stringify({ email, role: "system_admin" }).replace(/'/g, "''");
  return `INSERT INTO system_users(id,email,external_subject,role_id,status) VALUES('${id}','${escaped}','pending-access:${escaped}','system_admin','active') ON CONFLICT(email) DO NOTHING;
INSERT INTO audit_logs(id,actor,action,target_type,target_id,metadata_json) SELECT '${auditId}','deployment-bootstrap','system_user_seeded','system_user','${id}','${metaJson}' WHERE EXISTS(SELECT 1 FROM system_users WHERE id='${id}');`;
}
export async function seedSystemAdmins(client, emails) {
  for (const email of emails) await client.executeSql(seedSql(email));
  if (emails.length) console.log(`System administrator seed reconciled (${emails.length} configured identities).`);
}
