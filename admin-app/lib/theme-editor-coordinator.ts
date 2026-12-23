/**
 * COW-190 (M3) — coordination for theme detail loads in the admin editor.
 *
 * Kept free of React and DOM dependencies so the race interleavings between
 * selection changes and post-mutation refreshes can be tested deterministically.
 * The component owns the actual state updates; this class only decides whether a
 * request is still allowed to commit those updates.
 */
export class ThemeSelectionCoordinator {
  private generation = 0;
  private selectedId: string | null = null;

  /** Call synchronously whenever the editor selection changes. */
  select(id: string | null): void {
    this.selectedId = id;
  }

  get currentId(): string | null {
    return this.selectedId;
  }

  /**
   * Start a detail load. The returned guard stays true only while this is the
   * newest load and its theme is still the selected one.
   */
  beginDetail(id: string): () => boolean {
    const generation = ++this.generation;
    return () => generation === this.generation && id === this.selectedId;
  }

  /**
   * Refresh after a mutation that began on `actionId`.
   *
   * A refresh must never resurrect a previously selected theme: it skips the
   * detail load if the selection changed before or during the theme-list
   * request, and otherwise supplies a guard checked again before commit.
   * Returns true only when a detail load was actually started.
   */
  async refresh(
    actionId: string | null,
    listThemes: () => Promise<unknown>,
    loadDetail: (isCurrent: () => boolean) => Promise<void>,
  ): Promise<boolean> {
    if (actionId === null || actionId !== this.selectedId) return false;
    await listThemes();
    if (actionId !== this.selectedId) return false;
    const isCurrent = this.beginDetail(actionId);
    await loadDetail(isCurrent);
    return true;
  }
}

/**
 * Tracks overlapping detail loads so the editor stays locked until every
 * in-flight load settles. Each begin must have a matching end: a superseded
 * load may not commit state, but it still has to release its lock.
 */
export class PendingLoadTracker {
  private pending = 0;
  private readonly onChange: (active: boolean) => void;

  constructor(onChange: (active: boolean) => void) {
    this.onChange = onChange;
  }

  begin(): void {
    this.pending += 1;
    this.onChange(true);
  }

  end(): void {
    this.pending = Math.max(0, this.pending - 1);
    if (this.pending === 0) this.onChange(false);
  }

  get active(): boolean {
    return this.pending > 0;
  }
}
