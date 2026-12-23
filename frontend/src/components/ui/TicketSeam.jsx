/**
 * THE TICKET SEAM (docs/frameless-home.md, reference 5). Deals are vouchers,
 * so a deal card tears like one: a dashed perforation between two notches
 * that let the page show through. Purely decorative — every fact stays in
 * the content, and the notches are the page colour, so they read as holes
 * on any surface. Mount it at the top edge of the card's text block (the
 * media/text seam) inside a positioned parent.
 */
export default function TicketSeam() {
  return (
    <span aria-hidden="true" data-testid="ticket-seam" className="pointer-events-none">
      <span className="absolute inset-x-2 top-1.5 border-t border-dashed border-edge-2" />
      <span className="absolute left-0 top-1.5 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-0" />
      <span className="absolute right-0 top-1.5 h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-0" />
    </span>
  );
}
