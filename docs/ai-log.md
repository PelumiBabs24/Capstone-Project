Build 1


Prompt 1: Build 1 prompt (docs/build-1.md)


What I asked: Explain and check for bugs in waitlistQueue.js line 1 -52


What came back:How it works
waitlistQueue.js implements a FIFO queue using a linked list.

Node
Each Node contains:

value: the item stored in the node.
next: a reference to the following node, or null when it is the final node.
Nodes are not exported, so callers can only interact with the queue through its public methods.

Queue
The Queue maintains:

#head: the next item to remove.
#tail: the most recently added item.
#size: the number of items.
The # fields are private, JavaScript’s private class fields.

enqueue(value)
enqueue() creates a node and adds it at the tail.

If the queue is empty, the node becomes both the head and tail.
Otherwise, the old tail points to the new node, and the new node becomes the tail.
The size is incremented.
This is O(1) because it never walks through existing nodes.

dequeue()
dequeue() removes the head:

Returns undefined for an empty queue.
Saves the head’s value.
Moves the head to head.next.
Sets the tail to null if the queue becomes empty.
Decrements the size.
Returns the saved value.
This is also O(1).

For example:


The linked list is now:


peek()
peek() returns the head value without removing it.

It returns undefined if the queue is empty.

size
size is a getter backed by #size.

It is O(1). It does not count nodes by traversing the list.

toArray()
toArray() visits every node and creates a normal array snapshot.

It is O(n), but it is only a convenience/debugging method. It does not use Array.shift() and does not alter the queue.

Bug check
No bug is visible in the queue’s core behavior:

Empty queue: works.
Add to empty queue: sets head and tail.
Add multiple items: linked in arrival order.
Dequeue one item: removes and retains the remaining order.
Dequeue the final item: clears both head and tail.
Reuse after emptying: works.
size: stays synchronized.
The implementation meets the FIFO and O(1) requirements for enqueue, dequeue, peek, and size.

Minor point
The queue is generic, but it does not itself validate values. It accepts undefined, null, or any JavaScript value. If the waitlist requires valid entries, validation belongs in joinWaitlist(), which it already performs for the user ID and quantity.

The class could also remain simple and omit toArray(), but it is useful for tests and debugging.


What was wrong (or "nothing"):I noticed a waitlist bug occurs because offering tickets removes a customer from the queue without reserving the available seats. As a result, multiple customers can receive offers for the same seats, causing over-allocation.




Prompt 2:


What I asked:Fix the waitlist bug: reserve seats immediately when offering tickets, prevent duplicate offers, and release reservations when offers are accepted, rejected or expire. Preserve FIFO order and add tests for all scenarios.

Follow existing project conventions. Work only on `build-1`; never push to or modify shared `main`. Ensure money remains stored as whole integers in kobo/cents.


What came back:Updated the waitlist implementation on build-1.

Changes:

Reserved offered seats immediately.
Added duplicate waitlist and active-offer prevention.
Added accept, reject, and expiry lifecycle functions.
Preserved FIFO queue order.
Kept money in whole integer cents.
Added 6 waitlist lifecycle tests in test/waitlistOffers.test.js.
Verification:

All 6 waitlist tests pass.
npm run demo passes.
npm run benchmark passes.
Branch remains build-1; nothing was pushed or modified on main.
What was wrong (or "nothing"):nothing

Build 2

Prompt: Implement event publishing and summaries, stable merge sort, event filtering/search/sorting, and tests for Build 2 acceptance criteria.

What came back: Added domain sorting and search helpers, publishing and summary functions, unpublishing to satisfy the S04 acceptance criteria, a Node test script, and acceptance-focused tests.

What was wrong (or "nothing"): The first date-sort test expected title order before considering that one event had an earlier time on the same day. The test expectation was corrected to check chronological order first, then title and id for equal timestamps. No implementation rule was uncertain.

Build 3

Prompt: Document the layered architecture and booking lifecycle, add the booking state machine, and build a minimal HTTP router/server with static files, configuration, and tests.

What came back: Added the architecture diagrams, booking state machine, HTTP router and app, server configuration/entrypoint, a minimal public index page, and tests for state transitions, routing, HTTP health, error responses, malformed JSON, and static path containment.

What was wrong (or "nothing"): The workspace had no public/ directory, so a minimal index.html was added to make the static-file server demonstrably usable. No prompt rules were unclear.

Post-Review Fixes

Booking state machine (`src/services/domain/bookingStateMachine.js`): Updated `canTransition()` to check `Object.hasOwn(BOOKING_TRANSITIONS, from)` before reading the transitions. This prevents inherited properties such as `toString` and `constructor` from being treated as booking states. Unknown booking states safely return `false`.

Architecture documentation (`docs/architecture.md`): Changed `EVENTS ||--|{ TICKET_TIERS : offers` to `EVENTS ||--o{ TICKET_TIERS : offers`, representing that an event can have zero or more ticket tiers, including drafts that do not yet have tiers.

Testing and verification during the Build 3 review before merging PR #4:
- `node --test test/bookingStateMachine.test.js`: 3 passed, 0 failed.
- `npm test`: 42 passed, 0 failed.
