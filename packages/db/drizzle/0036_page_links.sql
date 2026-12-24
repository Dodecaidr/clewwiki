-- The ids of the pages a text links to, as in /spaces/KEY/pages/<id>.
CREATE FUNCTION "page_link_ids"("body" text) RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT coalesce(array_agg(DISTINCT lower(m[1])), '{}')
  FROM regexp_matches(body, '/pages/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', 'g') AS m
$$;--> statement-breakpoint
CREATE INDEX "pages_links_idx" ON "pages" USING gin (page_link_ids("body"));
