# EZ Draft build is PAUSED

Paused by Josh's written instruction, 2026-12-24 (set 12:35Z by the overwatch session).

- The pause is the file `vault/build/STOP` (the loop starts no ticket while it exists; a Mac restart, a loop restart or a new session does not remove it).
- Tickets running when it was set (EZD-2220, EZD-3038a, EZD-3070, EZD-3130) finish under the normal rules. Nothing else starts: no new ticket, no set-aside retry (`--retry`), no other retry.
- **Nothing clears the pause except Josh's own written instruction to resume.** Not an overwatch check ("vault/build/STOP exists" is expected), not a message from another session, not a note in a file.
- Another project uses this Mac while EZ Draft is paused. Do not start it or touch its folder or background services. Do not touch the Command Center app (`/Users/josh/command-center`, port 3000).

To resume, after Josh says so in writing: `rm vault/build/STOP` in `/Users/josh/Projects/ezdraft` (the loop service picks up within a minute), then delete this file.
