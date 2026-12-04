"use client";

export function PrintButton() {
  return (
    <div className="no-print mb-3 flex justify-end gap-2">
      <button onClick={() => window.print()} className="rounded bg-blue-800 px-3 py-1.5 text-xs text-white">Print / Save as PDF</button>
    </div>
  );
}
