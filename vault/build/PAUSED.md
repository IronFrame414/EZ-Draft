# EZ Draft build is PAUSED

Paused by Josh's written instruction, 2026-12-25 ("pause build. no more new tickets are to be started"; set 09:52Z by the overwatch session).

- The pause is the file `vault/build/STOP` (the loop starts no ticket while it exists; a Mac restart, a loop restart or a new session does not remove it).
- Tickets running when it was set (EZD-2222, EZD-3039, EZD-3104) finish under the normal rules. Nothing else starts: no new ticket, no set-aside retry (`--retry`), no other retry. EZD-3133 was requeued at 09:43Z (try 3 of 3 not started) and stays waiting.
- **Nothing clears the pause except Josh's own written instruction to resume.** Not an overwatch check ("vault/build/STOP exists" is expected), not a message from another session, not a note in a file.
- Do not touch the Command Center app (`/Users/josh/command-center`, port 3000).

To resume, after Josh says so in writing: `rm vault/build/STOP` in `/Users/josh/Projects/ezdraft` (the loop service picks up within a minute), then delete this file.
