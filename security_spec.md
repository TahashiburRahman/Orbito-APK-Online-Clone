# Orbito 3D Firestore Security Specification

## 1. Data Invariants
1. Default-deny catch-all (`/{document=**}`) rejects every unauthenticated or unlisted operation.
2. Only Firebase Anonymous Guest users (`sign_in_provider == 'anonymous'`) or Google-authenticated users with `request.auth.token.email_verified == true` may read or write `/rooms/{roomCode}` or `/matchmaking/{userId}`.
3. No PII (`email`, `phone`, `address`) is persisted anywhere in Firestore; only bounded `nickname` strings (1-18 chars) and game state live in documents.
4. `/rooms/{roomCode}` allows `get` only for the room participants (`hostUid` or `guestUid`), while the room is open (`status == 'waiting'`), or when checking non-existent code availability; `/rooms` `list` is completely denied (`allow list: if false`).
5. On `/rooms/{roomCode}`, turn actions (`game` updates) are only accepted from the currently active seat (`white.uid` when `currentPlayer == 'white'`, `black.uid` when `currentPlayer == 'black'`), require `status == 'playing'` and `winner == null`, and require strictly monotonic `actionSeq == existing().game.actionSeq + 1`.
6. Once a match reaches `status == 'finished'`, moves are permanently locked; only seat presence updates (`connected`) or mutual two-player rematch consensus (starting a fresh swapped-seat round) are permitted.
7. `/matchmaking/{userId}` can only be created/deleted by `userId == request.auth.uid`, and can only transition from `'waiting'` to `'matched'` when atomically paired with creating `/rooms/{roomCode}` verified via `getAfter(...)`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Room Create**: `auth: null`, create `/rooms/AB23CD` -> denied by `isSignedIn()`.
2. **Unverified Non-Anonymous Email Write**: `auth: { uid: 'u1', token: { email_verified: false, firebase: { sign_in_provider: 'password' } } }`, create `/rooms/AB23CD` -> denied by `isGuestOrVerified()`.
3. **Host Spoofing on Create**: `auth: u1`, create `/rooms/AB23CD` with `hostUid: 'u2'` -> denied by `incoming().hostUid == request.auth.uid`.
4. **Shadow Ghost Field**: `auth: u1`, create `/rooms/AB23CD` with extra field `isAdmin: true` -> denied by `data.keys().hasOnly(...)`.
5. **1MB Junk Room ID Poisoning**: `auth: u1`, write `/rooms/AAAA...1500chars` -> denied by `isValidRoomCode(roomCode)`.
6. **Oversized Board / Invalid Cell Poisoning**: `auth: u1`, write `game.board` with 17 items or `'hacked'` element -> denied by `board.size() == 16 && board.hasOnly(['empty', 'white', 'black'])`.
7. **Client Timestamp Forgery**: `auth: u1`, create `/rooms/AB23CD` with backdated `createdAt` -> denied by `incoming().createdAt == request.time`.
8. **Self-Join Own Waiting Room**: `auth: u1` (`hostUid`), update `/rooms/AB23CD` as `guestUid: 'u1'` -> denied by `request.auth.uid != existing().hostUid`.
9. **Out-of-Turn Move Cheat**: `auth: blackUid` sends move update while `existing().game.currentPlayer == 'white'` -> denied by turn-ownership check.
10. **Post-Game Winner Tampering**: `auth: whiteUid` tries to update `game.winner` after `existing().status == 'finished'` -> denied by terminal state lock (`isMoveAction` requires `existing().status == 'playing'`).
11. **Opponent Rematch Flag Forgery**: `auth: whiteUid` tries to set `black.rematchReady = true` -> denied by `isRematchReadyAction` allowing only caller's own seat key in `affectedKeys()`.
12. **Orphaned Matchmaking Ticket Match**: `auth: u2` updates `/matchmaking/u1` to `status: 'matched'` without atomically creating `/rooms/{roomCode}` in the same transaction -> denied by `getAfter(/databases/$(database)/documents/rooms/$(incoming().roomCode))`.
