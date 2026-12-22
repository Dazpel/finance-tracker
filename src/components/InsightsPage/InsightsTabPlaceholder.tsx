// Shown while a tab's code loads. Roughly as tall as the first card of either
// tab, so the page does not jump when the content replaces it.
export default function InsightsTabPlaceholder() {
  return (
    <div
      role="status"
      aria-label="Loading charts"
      className="h-[460px] w-full rounded-large bg-default-100 motion-safe:animate-pulse"
    />
  );
}
