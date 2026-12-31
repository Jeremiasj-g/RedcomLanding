-- Limit direct authenticated inserts to the user's own assigned branches.
-- The API also checks these assignments before using its service-role client.
-- Rollback: ALTER POLICY vendo_requests_insert_own ON public.vendo_requests
--   WITH CHECK (requested_by = auth.uid());
ALTER POLICY vendo_requests_insert_own ON public.vendo_requests
WITH CHECK (
  requested_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.user_branches ub
    WHERE ub.user_id = (SELECT auth.uid())
      AND lower(btrim(ub.branch)) = vendo_requests.branch_code
  )
  AND (SELECT public.auth_can_access_module('vendo_requests'))
);
