-- Defense in depth on top of the RLS deny-all (20260503120000_enable_rls_lockdown).
--
-- `anon` and `authenticated` are the roles behind Supabase's public Data API. This app
-- never uses them: Prisma connects as `postgres`, and Supabase Auth works in its own
-- `auth` schema with its own role. So they need no access to the tables here.
-- RLS does not cover TRUNCATE, which Supabase's default grants include.
--
-- The default-privileges part covers tables created later by the role running this
-- migration (`postgres`), so a new table does not get the grants back.
--
-- Functions are NOT covered: `public` has none, but Postgres lets everyone run a new one.
-- If you add one, also run REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC, anon, authenticated.
--
-- The role check keeps this working on databases without Supabase's roles, such as a
-- plain local Postgres or Prisma's shadow database.
--
-- To undo: GRANT the privileges again. No data is touched.

DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
    END IF;
  END LOOP;
END
$$;
