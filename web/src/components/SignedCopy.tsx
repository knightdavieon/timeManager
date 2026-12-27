import type { SignedDocument } from '../api';
import { Brand } from '../branding/Logo';
import { formatManilaDateTime } from '../time';

/** A signed document as it was signed. The text is always shown as plain text. */
export function SignedCopy({ copy, cafeLine }: { copy: SignedDocument; /** For the cafe to sign by hand on paper. */ cafeLine?: boolean }) {
  return (
    <article className="paper" aria-label={`${copy.title}, signed copy`}>
      <div className="paper-head">
        <div>
          <h2>{copy.title}</h2>
          <p>
            Version {copy.version}, {copy.staffName}
          </p>
        </div>
        <Brand />
      </div>
      <p className="doc-text">{copy.text}</p>
      <div className="signed-by">
        <dl className="lines">
          <div>
            <dt>Full name</dt>
            <dd>{copy.fullName}</dd>
          </div>
          <div>
            <dt>Address</dt>
            <dd>{copy.address}</dd>
          </div>
          <div>
            <dt>Signed on (Manila time)</dt>
            <dd>{formatManilaDateTime(copy.signedAt)}</dd>
          </div>
        </dl>
        <p>Signature</p>
        <img className="signature" src={`data:image/png;base64,${copy.signature}`} alt={`Signature of ${copy.fullName}`} />
        {cafeLine && <p className="cafe-line">For the cafe: name, signature and date</p>}
      </div>
    </article>
  );
}
