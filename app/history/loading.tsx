/** Skeleton in the page's own shapes while sessions load. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading your history">
      <div className="breathe h-10 w-64 rounded-xl bg-grey" />
      <div className="breathe h-56 rounded-[28px] border border-ink/20 bg-grey" />
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="breathe h-20 rounded-[24px] border border-ink/20 bg-grey"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}
