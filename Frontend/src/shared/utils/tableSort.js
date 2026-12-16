/**
 * Click-to-sort for every admin table header that shows the up/down arrows.
 * One delegated listener (installed by AdminLayout) instead of sort state in 40 pages.
 * Tables that already sort themselves are marked with data-own-sort and left alone.
 *
 * shortcut: it reorders the rows on screen, so on a paginated table it sorts the current page only;
 * move the sort to the API for a table that must sort across pages.
 */
const ARROWS = 'svg.lucide-arrow-up-down, svg.lucide-arrow-down-up, svg.lucide-chevrons-up-down';
const MONTHS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;

/** Cell text -> number (money, counts), timestamp (dates) or lower-case text. null = empty. */
export function sortValue(text) {
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!t || /^(-+|—|n\/?a)$/i.test(t)) return null;
    // whole cell is a number, or it starts with a rupee amount ("₹105.00 COD")
    const num = t.match(/^-?\s?₹\s?-?[\d,]+(\.\d+)?/)?.[0] || t.match(/^-?[\d,]+(\.\d+)?\s?%?$/)?.[0];
    if (num) return Number(num.replace(/[₹,%\s]/g, ''));
    const dmy = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/); // Indian order: day first
    if (dmy) return new Date(+dmy[3], dmy[2] - 1, +dmy[1]).getTime();
    if (MONTHS.test(t) && /\d{4}/.test(t)) {
        const at = Date.parse(t.replace(/,| at /g, ' ').replace(/(am|pm)\b/i, ' $1'));
        if (!Number.isNaN(at)) return at;
    }
    return t.toLowerCase();
}

/** dir 1 = ascending, -1 = descending. Empty cells stay at the bottom either way. */
export function compareCells(a, b, dir) {
    const x = sortValue(a);
    const y = sortValue(b);
    if (x === null || y === null) return (x === null) - (y === null);
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
    return String(x).localeCompare(String(y), undefined, { numeric: true }) * dir;
}

const isSortable = (th) => Boolean(th && th.querySelector(ARROWS) && !th.closest('table')?.hasAttribute('data-own-sort'));

function sortTable(table) {
    const th = table.querySelector('thead th[aria-sort]');
    const body = table.tBodies[0];
    if (!th || !body) return;
    const rows = Array.from(body.rows);
    const width = th.parentElement.cells.length;
    // "Loading" / "No data" / expanded detail rows span columns: leave such a table as it is
    if (rows.some((r) => r.cells.length !== width)) return;
    const col = th.cellIndex;
    const dir = th.getAttribute('aria-sort') === 'ascending' ? 1 : -1;
    const sorted = [...rows].sort((a, b) => compareCells(a.cells[col].textContent, b.cells[col].textContent, dir));
    if (sorted.some((r, i) => r !== rows[i])) sorted.forEach((r) => body.appendChild(r));
}

export function installTableSort(root = document) {
    const toggle = (event) => {
        const th = event.target.closest?.('th');
        if (!isSortable(th)) return;
        if (event.type === 'keydown') {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
        }
        const next = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
        th.closest('table').querySelectorAll('th[aria-sort]').forEach((other) => other.removeAttribute('aria-sort'));
        th.setAttribute('aria-sort', next);
        sortTable(th.closest('table'));
    };

    // New data (page change, search, refresh) is re-sorted, and new headers become keyboard reachable.
    let queued = false;
    const refresh = () => {
        queued = false;
        root.querySelectorAll('th').forEach((th) => { if (isSortable(th)) th.tabIndex = 0; });
        root.querySelectorAll('th[aria-sort]').forEach((th) => { if (isSortable(th)) sortTable(th.closest('table')); });
    };
    const observer = new MutationObserver(() => {
        if (!queued) { queued = true; requestAnimationFrame(refresh); }
    });
    observer.observe(root.body || root, { childList: true, subtree: true, characterData: true });
    root.addEventListener('click', toggle);
    root.addEventListener('keydown', toggle);
    refresh();

    return () => {
        observer.disconnect();
        root.removeEventListener('click', toggle);
        root.removeEventListener('keydown', toggle);
    };
}
