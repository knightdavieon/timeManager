export function ErrorText({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="error">
      {children}
    </p>
  ) : null;
}
