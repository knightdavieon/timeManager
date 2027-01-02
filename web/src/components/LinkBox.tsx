/** A link shown once, to send by hand. Tapping it selects all of it, ready to copy. */
export function LinkBox({ label, path, token }: { label: string; path: '/join' | '/join-owner'; token: string }) {
  return (
    <label>
      {label}
      <textarea
        className="link-box"
        readOnly
        rows={3}
        value={`${window.location.origin}${path}#${token}`}
        onFocus={(e) => e.target.select()}
      />
    </label>
  );
}
