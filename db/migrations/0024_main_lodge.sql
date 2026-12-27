-- Main lodge (CLEMENCE, 27 Dec 2026): CessPoints can only be used at the student's main lodge.
-- The main lodge is the first lodge where they bought a plan; a Lord admin can set another one here.
alter table customers add column if not exists main_lodge_id uuid references lodges(id) on delete set null;
