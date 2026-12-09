/** Testlerin oluşturduğu geçici kullanıcıları ve haneleri siler (e2e-…@example.com). */
import { test as teardown } from "@playwright/test";
import { E2E_EMAIL_DOMAIN, E2E_EMAIL_PREFIX, openDb } from "./helpers";

teardown("geçici test verisini sil", async () => {
  const { pool } = openDb();
  const pattern = `${E2E_EMAIL_PREFIX}%${E2E_EMAIL_DOMAIN}`;
  try {
    await pool.query(
      `delete from household where id in (
         select m.household_id from membership m join "user" u on u.id = m.user_id where u.email like $1
       ) and not exists (
         select 1 from membership m2 join "user" u2 on u2.id = m2.user_id where m2.household_id = household.id and u2.email not like $1
       )`,
      [pattern],
    );
    await pool.query(`delete from "user" where email like $1`, [pattern]);
    await pool.query(`delete from email_log where "to" like $1`, [pattern]);
  } finally {
    await pool.end();
  }
});
