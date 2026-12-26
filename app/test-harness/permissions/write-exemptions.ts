// EZD-102 section 3 harness row (vault/plans/EZD-102.md): the write paths that need no
// requireApiPermission( call, each with its reason. New entries need code-reviewer and security-reviewer
// approval.
export const WRITE_PERMISSION_EXEMPTIONS: ReadonlyArray<{ path: string; reason: string }> = [
  {
    path: 'app/src/app/api/monitoring/route.ts',
    reason: 'public error tunnel, no user (EZD-024)',
  },
  {
    path: 'app/src/server/auth/actions.ts',
    reason: 'sign-in, before a member session (EZD-007d, EZD-033)',
  },
  {
    path: 'app/src/server/onboarding/actions.ts',
    reason:
      'a new company signing up, before any member session: the sign-up form writes only a company_signup row (signup_request) and Finish on the emailed link makes the company (finish_company_signup), both service_role only (EZD-1713)',
  },
  {
    path: 'app/src/app/api/profile/route.ts',
    reason: 'own profile; every signed-in user, S15 Permissions (EZD-108)',
  },
  {
    path: 'app/src/app/api/profile/password/route.ts',
    reason: 'own password; every signed-in user, Q-0096 P6 (EZD-108)',
  },
  {
    path: 'app/src/app/api/profile/ai-key/route.ts',
    reason:
      'own Anthropic key; every signed-in user, because Edit model is per project (Q-0638; EZD-5601)',
  },
  {
    path: 'app/src/app/api/profile/notifications/route.ts',
    reason:
      'every user changes their own notification settings; no permission switch (S15; Q-0393; EZD-140)',
  },
  {
    path: 'app/src/app/api/profile/rail-order/route.ts',
    reason:
      'every user sets the tool order of their own rail; no permission switch (Q-0038, Q-0122; EZD-230)',
  },
  {
    path: 'app/src/app/api/settings/users/[id]/password/route.ts',
    reason:
      'Owner preset, no switch; checked inside owner_password_target and record_member_password_set, Q-0096 P4 (EZD-105b)',
  },
  {
    path: 'app/src/app/api/share-links/resolve/route.ts',
    reason:
      'the signed-out client link lookup (no member session; POST keeps the token out of URLs); anon may only run resolve_share_link, which writes nothing but its event_log row (EZD-1201; Q-0700)',
  },
  {
    path: 'app/src/app/api/worker/exchange/route.ts',
    reason:
      'the local render worker program (no member session); trusted only by the one-time token, used once within 1 hour, checked by render_worker_exchange (anon, security definer) (EZD-1104a; 13b R14, R18)',
  },
  {
    path: 'app/src/app/api/worker/heartbeat/route.ts',
    reason:
      'the local render worker program (no member session); trusted only by the key of the worker, checked by render_worker_heartbeat (anon, security definer) (EZD-1104a; 13b R14, R18)',
  },
  {
    path: 'app/src/app/api/worker/claim/route.ts',
    reason:
      'the local render worker program (no member session); trusted only by the key of the worker, checked by render_worker_claim (anon, security definer) (EZD-1104a; 13b R14, R18)',
  },
  {
    path: 'app/src/app/api/worker/complete/route.ts',
    reason:
      'the local render worker program (no member session); trusted only by the key of the worker and the run id of its claim, checked by render_worker_complete (anon, security definer) (EZD-1104a; 13b R14, R18)',
  },
  {
    path: 'app/src/app/api/worker/fail/route.ts',
    reason:
      'the local render worker program (no member session); trusted only by the key of the worker and the run id of its claim, checked by render_worker_fail (anon, security definer) (EZD-3143; 13b R14, R18)',
  },
  {
    path: 'app/src/app/api/billing/stripe-webhook/route.ts',
    reason:
      'Stripe webhook (no member session); trusted only by the Stripe-Signature over the raw body, writes only through billing_apply_subscription (service_role) (EZD-1711)',
  },
  {
    path: 'app/src/app/api/c/[token]/selections/route.ts',
    reason:
      "the signed-out client's choice (no member session; the link is the key); anon may only run choose_selection, which checks the live link, the send's frozen offers and the approval lock (EZD-1208; S18b Choose)",
  },
  {
    path: 'app/src/app/api/c/[token]/surfaces/route.ts',
    reason:
      "the signed-out client's Approve on one surface (no member session; the link is the key); anon may only run approve_surface, which checks the live link and that the surface is in the send's frozen list, and stores the frozen selection id, never one the caller sends (EZD-3135b; EZD-3135a)",
  },
  {
    path: 'app/src/app/api/c/[token]/verify-email/route.ts',
    reason:
      "the signed-out client's email check before signing (no member session; the link is the key); anon may only run verify_client_email, which checks the live link, compares with the project's customer email and counts wrong tries (EZD-1210; R24 #32; 03b rule 11)",
  },
  {
    path: 'app/src/app/api/c/[token]/approve/route.ts',
    reason:
      "the signed-out client's Approve (no member session; the link is the key); anon may only run approve_selection_set, which checks the live link, the email again under the verify limit, the printed name, one chosen selection, and that the send is the newest and not approved yet; the signature file is written only after that check, in the send's own approvals folder (EZD-1211; S18 Approve)",
  },
  {
    path: 'app/src/app/api/c/[token]/comments/route.ts',
    reason:
      "the signed-out client's comments and replies (no member session; the link is the key; S18 Permissions: anyone with the link can comment); anon may only run add_client_comment, which checks the live link, that the render or sheet is one the link shows or the thread is a client pin, the text, the pen strokes (at most 50 of 2,000 points, EZD-1216), and 20 comments per link per hour (EZD-1204; 03b rule 11)",
  },
];
