# P1 Nutrition — server-side mass check candidate

08-12-2026. Branch based on pilot PR #96 at 26eb7bbd. **Review only, no migration or remote execution.** This is a narrow database-side companion to the new manual-entry validation, not a clinical validator or complete nutrition certification.

## Design
The original V1 parser remains permissive for historical snapshots. Changing it would also reject previously accepted receipts on replay, prevent void/correction of old meals, or obstruct restoration. The candidate runs only on the new-save path of the authorized meal write core, after replay detection and existing scope/revision checks. Failure rolls back the complete transaction (including any header/revision inserted before validation). It does not update past data, calculate calories from macros, assume missing equals zero, or change RLS/grants on existing objects. A private invoker helper is not executable by public/anon/authenticated. The original source shape is checked before a narrow replacement; exact environment function definitions and checksums still require review before installation. PostgreSQL documentation: https://www.postgresql.org/docs/current/sql-createfunction.html.

Known protein + carbohydrate + fat above 101.5 g per 100 g is rejected, matching the current UI rule. This is a nominal mass sanity check with an allowance derived from rounding three declarations to whole grams, not a legally approved tolerance or assurance that values below it are correct. Verify with a nutrition professional and food-source methodology before adopting. No new energy prescription. Do not silently normalize food records.

## Test gate
`commercial/tests/pilot-server-nutrition.test.ts` exercises canonical professional and prepared own-account RPCs on synthetic disposable PGlite only. Includes old impossible snapshot replay/void, conflicting receipt, rejecting new impossible inputs, partial-null cases, boundary, mixed-item rollback, invalid correction, other-client denial, private helper ACL and unexpected-source refusal. Test runner currently pending. PGlite claims are not real GoTrue or deployed PostgREST evidence.

## Remaining
- The prepared candidate is not in the canonical installer; no historical migration/checksum edited. Generate an actual incremental migration with the supported Supabase CLI only after review, including exact installed function definitions, version selection, privileges, real Auth negative matrix, and restore rehearsal.
- **Scope is meal diary only.** Recipe/plan publication and private plan adjustments require separate review of document lifecycle, frozen ingredients, replays and provenance. Do not claim all nutrition writing is protected.
- The provider error remains conservatively handled by existing adapters. Before activation, distinguish an explicit transactional validation rejection from network/unknown outcome without retrying writes or weakening receipt semantics.
- Supabase staging/private were inactive at last check. Do not resume or apply candidate automatically. PR #96 remains independent and must pass full CI. No pilot approval or increased cost.
