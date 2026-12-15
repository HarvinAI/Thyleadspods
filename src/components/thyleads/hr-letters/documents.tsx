import type { ReactNode } from "react";
import { inr, inWords, longDate, plainDate, firstName } from "@/lib/hr-letters/format";
import { PRONOUNS, type DocKind, type Fields } from "./model";


export type Assets = { signature?: string; stamp?: string };

const ADDRESS = "#164, 1st Cross, 1st Main, AECS Layout, Sanjay Nagar, Bengaluru, Karnataka 560094, India";
const CIN = "U72900KA2021PTC152703";

function v(value: string | undefined, label: string): ReactNode {
  const t = (value || "").trim();
  return t ? t : <span className="hr-blank">[{label}]</span>;
}
function d(iso: string, label: string, fmt = longDate): ReactNode {
  return iso ? fmt(iso) : <span className="hr-blank">[{label}]</span>;
}

export function Mark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 78 78" className={className} aria-hidden="true">
      <path d="M33.54 78V20.0792H12.48V10.8119H67.86V27.0297H78V0H0V30.8911H21.84V78H33.54Z" fill="currentColor" />
      <path d="M55.38 20.0792H43.68V78H78V68.7327H55.38V20.0792Z" fill="currentColor" />
    </svg>
  );
}

function Sheet({ children, landscape = false }: { children: ReactNode; landscape?: boolean }) {
  return (
    <div
      className={`hr-sheet theme-static relative overflow-hidden bg-[#ffffff] text-[#1d1b24] font-[family-name:Poppins,sans-serif] ${landscape ? "w-[297mm] h-[210mm]" : "w-[210mm] h-[297mm]"}`}
    >
      {children}
    </div>
  );
}

function Letterhead() {
  return (
    <div className="flex items-end justify-between gap-6 pb-[5mm] border-b border-[#1d1b24]">
      <div className="flex items-center gap-[3mm]">
        <span className="flex h-[13mm] w-[13mm] items-center justify-center rounded-[2.5mm] bg-[#6800FF]">
          <Mark className="h-[8mm] w-[8mm] text-[#ffffff]" />
        </span>
        <div>
          <p className="text-[15pt] font-semibold leading-none tracking-[-0.01em]">Thyleads</p>
          <p className="mt-[1.2mm] text-[6.5pt] font-semibold tracking-[0.18em] text-[#5b5866]">THYLEADS PRIVATE LIMITED</p>
        </div>
      </div>
      <p className="text-right text-[7pt] leading-[1.5] text-[#5b5866]">
        sales@thyleads.com<br />+91 87696 73818<br />www.thyleads.com
      </p>
    </div>
  );
}

function Footer() {
  return (
    <div className="absolute inset-x-[20mm] bottom-[9mm] border-t border-[#d9d6e0] pt-[2.5mm] text-center text-[6.8pt] leading-[1.6] text-[#6b6875]">
      <p>Thyleads Private Limited · {ADDRESS}</p>
      <p>CIN: {CIN} · sales@thyleads.com · www.thyleads.com</p>
    </div>
  );
}

function SignBlock({ f, a, label = "For Thyleads Private Limited" }: { f: Fields; a: Assets; label?: string }) {
  return (
    <div className="mt-[8mm] break-inside-avoid">
      <p className="font-semibold">{label}</p>
      <div className="relative h-[24mm]">
        {a.signature && <img src={a.signature} alt="" className="absolute left-0 top-[4mm] h-[15mm]" />}
        {a.stamp && <img src={a.stamp} alt="" className="absolute left-[30mm] top-[1mm] h-[23mm] opacity-90" />}
      </div>
      <p className="font-semibold">{v(f.signer, "Signatory")}</p>
      <p className="text-[#4a4754]">{v(f.signerTitle, "Title")}</p>
    </div>
  );
}

function LetterPage({ children }: { children: ReactNode }) {
  return (
    <Sheet>
      <div className="px-[20mm] pt-[14mm]">
        <Letterhead />
        <div className="pt-[8mm] text-[10pt] leading-[1.6] [&_p+p]:mt-[3.2mm]">{children}</div>
      </div>
      <Footer />
    </Sheet>
  );
}

function Title({ children }: { children: ReactNode }) {
  return <h1 className="mb-[6mm] text-center text-[13pt] font-semibold tracking-[0.01em] underline underline-offset-[1.6mm] decoration-[0.3mm]">{children}</h1>;
}

function Meta({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <table className="mb-[5mm] text-[10pt]">
      <tbody>
        {rows.map(([k, val]) => (
          <tr key={k}>
            <td className="w-[38mm] py-[0.6mm] pr-[4mm] align-top text-[#5b5866]">{k}</td>
            <td className="py-[0.6mm] font-semibold">{val}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PayTable({ f, withVariable }: { f: Fields; withVariable: boolean }) {
  const rows = f.pay.filter((r) => r.label.trim());
  const fixed = rows.reduce((s, r) => s + (r.annual || 0), 0);
  const fixedM = rows.reduce((s, r) => s + Math.round((r.annual || 0) / 12), 0);
  const variable = withVariable ? f.variableAnnual || 0 : 0;
  const cell = "border border-[#2a2833] px-[4mm] py-[2.4mm]";
  return (
    <table className="mx-auto my-[6mm] w-[150mm] border-collapse text-[9.5pt]">
      <thead>
        <tr className="bg-[#F3EEFF]">
          <th className={`${cell} text-left font-semibold`}>Components</th>
          <th className={`${cell} text-right font-semibold`}>Monthly CTC (INR)</th>
          <th className={`${cell} text-right font-semibold`}>Annual CTC (INR)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td className={cell}>{r.label}</td>
            <td className={`${cell} text-right tabular-nums`}>₹{inr(Math.round((r.annual || 0) / 12))}</td>
            <td className={`${cell} text-right tabular-nums`}>₹{inr(r.annual)}</td>
          </tr>
        ))}
        {variable > 0 && (
          <>
            <tr className="font-semibold">
              <td className={cell}>Total CTC (Fixed)</td>
              <td className={`${cell} text-right tabular-nums`}>₹{inr(fixedM)}</td>
              <td className={`${cell} text-right tabular-nums`}>₹{inr(fixed)}</td>
            </tr>
            <tr>
              <td className={cell}>Variable (PLI)</td>
              <td className={`${cell} text-right tabular-nums`}>₹{inr(Math.round(variable / 12))}</td>
              <td className={`${cell} text-right tabular-nums`}>₹{inr(variable)}</td>
            </tr>
          </>
        )}
        <tr className="bg-[#F3EEFF] font-semibold">
          <td className={cell}>Total CTC</td>
          <td className={`${cell} text-right tabular-nums`}>₹{inr(fixedM + Math.round(variable / 12))}</td>
          <td className={`${cell} text-right tabular-nums`}>₹{inr(fixed + variable)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function totalCtc(f: Fields, withVariable: boolean): number {
  return f.pay.reduce((s, r) => s + (r.annual || 0), 0) + (withVariable ? f.variableAnnual || 0 : 0);
}

function Clause({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="mt-[4.5mm] first:mt-0">
      <p className="font-semibold">{n}. {title}</p>
      <div className="mt-[1.5mm] text-justify [&_p+p]:mt-[2.5mm]">{children}</div>
    </div>
  );
}

function OfferLetter({ f, a }: { f: Fields; a: Assets }) {
  const hi = f.salutation.trim() || firstName(f.name);
  return (
    <>
      <LetterPage>
        <Title>Letter of Offer for Employment</Title>
        <p><b>Date:</b> {d(f.date, "Date")}</p>
        <p className="!mt-[5mm]">To,<br /><b>{v(f.name.toUpperCase(), "Full name")}</b><br />{v(f.address, "City, State")}</p>
        <p className="!mt-[5mm]">Dear {v(hi, "First name")},<br /><b>Subject: Letter of Offer for Employment</b></p>
        <div className="mt-[4mm] text-justify [&_p+p]:mt-[3mm]">
          <p>We are pleased to welcome you with this offer of appointment as <b>&ldquo;{v(f.designation, "Designation")}&rdquo;</b> on behalf of Thyleads Private Limited in {v(f.workLocation, "Work location")}.</p>
          <p>You will be paid gross emoluments as detailed in Annexure A.</p>
          <p>Your employment with us will be governed by the Terms &amp; Conditions detailed in Annexure B. Detailed terms and conditions of employment shall be included in the letter of appointment / employment agreement, which needs to be signed at the time of appointment.</p>
          <p>This offer has been made based on the information furnished by you. If there is a discrepancy in the copies of documents or certificates given by you as proof of the above, we retain the right to review our offer of employment.</p>
          <p>Employment as per this offer is subject to you being medically fit.</p>
          <p>Please sign and return a digitally signed copy of this letter in token of your acceptance.</p>
          <p>We congratulate you on your appointment and wish you a long and successful career with us.</p>
          <p>This offer is valid subject to you joining on or before <b>{d(f.joinBy, "Join-by date")}</b>, and stands revoked / withdrawn if you are unable to join by the date mentioned herein.</p>
        </div>
        <SignBlock f={f} a={a} />
      </LetterPage>

      <LetterPage>
        <Title>Annexure A</Title>
        <Meta rows={[["Name", v(f.name.toUpperCase(), "Full name")], ["Title", v(f.designation, "Designation")]]} />
        <PayTable f={f} withVariable={f.variableAnnual > 0} />
        <SignBlock f={f} a={a} />
      </LetterPage>

      <LetterPage>
        <Title>Annexure B</Title>
        <div className="text-[9.6pt] leading-[1.6]">
          <Clause n={1} title="Compensation">
            <p>Your remuneration package is strictly confidential between you and the Company and should not be discussed with or divulged to anyone in any manner whatsoever. Annual variable pay is contingent on performance metrics, which will be communicated to you, and on the overall performance of the Company.</p>
          </Clause>
          <Clause n={2} title="Nature of Work">
            <p>You will work at a high standard of initiative, creativeness, efficiency and economy in the organisation. The nature of work and responsibilities will be assigned and explained to you by your senior from time to time.</p>
          </Clause>
          <Clause n={3} title="Probation & Employment Separation">
            <p>Probation is of three (3) months (the Probation Period), during which your employment is terminable, with separation initiated either by the employee or by the Company, by providing five days&rsquo; notice. After, and only upon, successful completion of the Probation Period, your employment is terminable by providing sixty days&rsquo; notice, whether the separation is initiated by the employee or by the Company.</p>
            <p>In addition to the above, the Senior Management of the Company, or a deputy nominated by them, shall in their sole discretion be entitled to terminate the employment of the employee forthwith, without any notice or payment of any kind whatsoever in lieu of notice or otherwise, in the case of any act of dishonesty, disobedience, insubordination, intemperance, fraud, or any other misconduct, neglect of duty or incompetence, whether or not in connection with another, in the discharge of duty on the part of the employee; or the breach by the employee of any of the terms, conditions or stipulations contained in this offer; or any other reason as deemed fit.</p>
          </Clause>
        </div>
        <SignBlock f={f} a={a} />
      </LetterPage>

      <LetterPage>
        <div className="text-[9.6pt] leading-[1.6]">
          <Clause n={4} title="Confidentiality">
            <p>During your employment with the Company, you shall at all times observe strict confidentiality and secrecy with respect to any technical, trade or business data, customers&rsquo; names, Business Associate details, business details or any other information that may come to your knowledge or possession, which according to the Company are necessarily confidential and form valuable property of the Company. You will also be responsible for the protection and furtherance of the Company&rsquo;s best interests at all times, including after you cease to be on the Company&rsquo;s rolls.</p>
            <p>Any violation, however small, of the above obligations during the term of employment shall constitute a serious breach of employment terms and shall justify immediate termination, at the sole discretion of the Company, without notice or payment in lieu of notice.</p>
            <p>The employee will keep confidential, even after termination of employment, all of the Employer&rsquo;s business agreements, tariffs or pricing information, customer and supplier names, details of Business Associates or Investors, private matters and other confidential information regarding the business of the Company, its employees and its principals, and shall not disclose any such information to anyone. The employee shall keep the details of this appointment letter confidential.</p>
          </Clause>
          <Clause n={5} title="Representation">
            <p>You hereby represent and warrant to the Company that you are not party to any written or oral agreement with any third party that would restrict your ability to enter into this Agreement or the Confidentiality and Proprietary Information Agreement, or to perform your obligations hereunder, and that you will not, by joining the Company, breach any non-disclosure, proprietary rights, non-competition, non-solicitation or other covenant in favour of any third party.</p>
            <p>You hereby represent and warrant that you shall not engage, appoint or recruit any immediate family member without prior written approval from the Company, including but not limited to as a vendor, associate, employee or in any other position that may influence the relationship or your performance, including but not limited to any commercial arrangement.</p>
          </Clause>
        </div>
        <SignBlock f={f} a={a} />
      </LetterPage>

      <LetterPage>
        <div className="text-[9.6pt] leading-[1.6]">
          <Clause n={6} title="Non-Compete">
            <p>The employee shall not, both during the term of employment and following the effective termination of employment, recruit or attempt to recruit, directly or indirectly (for instance through a temp agency), any employee of the Company, or have direct or indirect recourse to the services of those employees on a self-employed basis.</p>
            <p>You shall not own, manage, operate, consult for or be employed in a business substantially similar to, or competitive with, the present business of the Company or such other business activity in which the Company may engage during the term of employment.</p>
            <p>The above conditions shall be in full force and effect for two years following termination of employment, notwithstanding the cause or reason for termination.</p>
          </Clause>
          <p className="mt-[5mm] text-justify">The above terms and conditions are based on the Company&rsquo;s policies, procedures and other rules currently applicable in India and are subject to amendments and adjustments from time to time. In all matters, including those not specifically covered here such as travel, retirement, etc., you will be governed by the rules of the Company in force from time to time.</p>
        </div>
        <SignBlock f={f} a={a} />
        <div className="mt-[12mm] border-t border-[#d9d6e0] pt-[7mm]">
          <p className="text-center text-[11pt] font-semibold">Employee Declaration</p>
          <p className="mt-[3mm] text-center">With my signature below, I accept the offer of employment.</p>
          <div className="mt-[16mm] grid grid-cols-2 gap-[20mm] text-center text-[9pt] text-[#4a4754]">
            <div className="border-t border-[#1d1b24] pt-[2mm]">Name</div>
            <div className="border-t border-[#1d1b24] pt-[2mm]">Signature &amp; Date</div>
          </div>
        </div>
      </LetterPage>
    </>
  );
}

function PromotionLetter({ f, a }: { f: Fields; a: Assets }) {
  const hi = f.salutation.trim() || firstName(f.name);
  return (
    <>
      <LetterPage>
        <p><b>Date:</b> {d(f.date, "Date")}</p>
        <div className="mt-[5mm]">
          <Meta rows={[
            ["Employee name", v(f.name.toUpperCase(), "Full name")],
            ["Emp. ID", v(f.empId, "Emp. ID")],
            ["Designation", v(f.designation, "Current designation")],
            ["New designation", v(f.newDesignation, "New designation")],
          ]} />
        </div>
        <p><b>Subject: Letter of Promotion</b></p>
        <p>Dear {v(hi, "First name")},</p>
        <p className="text-justify">It gives us great pleasure to inform you that, in recognition of your contributions to the organisation, you have been promoted to <b>{v(f.newDesignation, "New designation")}</b>, with effect from <b>{d(f.effectiveDate, "Effective date")}</b>. Your revised compensation is detailed in Annexure A.</p>
        <p>All other terms and conditions of your employment remain unaltered.</p>
        <p>Congratulations, and keep up the good work! We look forward to working together to build a successful business.</p>
        <p className="!mt-[6mm]">Yours faithfully,</p>
        <SignBlock f={f} a={a} />
      </LetterPage>
      <LetterPage>
        <Title>Annexure A</Title>
        <Meta rows={[["Name", v(f.name, "Full name")], ["Title", v(f.newDesignation, "New designation")], ["Effective date", d(f.effectiveDate, "Effective date")]]} />
        <PayTable f={f} withVariable={f.variableAnnual > 0} />
        {f.incentiveNote.trim() && <p className="mx-auto w-[150mm] text-justify text-[9.5pt]">{f.incentiveNote.trim()}</p>}
        <SignBlock f={f} a={a} />
      </LetterPage>
    </>
  );
}

function RevisionLetter({ f, a }: { f: Fields; a: Assets }) {
  const total = totalCtc(f, true);
  const subject = f.confirm ? "Confirmation of Services and Revision of Salary" : "Revision of Salary";
  return (
    <>
      <LetterPage>
        <p><b>Date:</b> {d(f.date, "Date")}</p>
        <div className="mt-[5mm]">
          <Meta rows={[["Employee name", v(f.name, "Full name")], ["Emp. ID", v(f.empId, "Emp. ID")], ["Designation", v(f.designation, "Designation")]]} />
        </div>
        <p><b>Subject: {subject}</b></p>
        <p>Dear {v(f.salutation.trim() || firstName(f.name), "First name")},</p>
        {f.confirm ? (
          <p className="text-justify">It gives us great pleasure to inform you that, in recognition of your contributions to the organisation, we are pleased to confirm your employment with effect from <b>{d(f.effectiveDate, "Effective date")}</b>.</p>
        ) : (
          <p className="text-justify">It gives us great pleasure to inform you that, in recognition of your contributions to the organisation, your salary has been revised with effect from <b>{d(f.effectiveDate, "Effective date")}</b>.</p>
        )}
        <p className="text-justify">Your salary has been revised to <b>INR {total ? `${inr(total)}/-` : <span className="hr-blank">[CTC]</span>} per annum ({total ? `Rupees ${inWords(total)} only` : "in words"})</b> as CTC, with effect from <b>{d(f.effectiveDate, "Effective date")}</b>. The break-up is given in Annexure A.</p>
        <p>All other terms and conditions of your employment remain unaltered.</p>
        <p>Congratulations, and keep up the good work! We look forward to working together to build a successful business.</p>
        <p className="!mt-[6mm]">Yours faithfully,</p>
        <SignBlock f={f} a={a} />
      </LetterPage>
      <LetterPage>
        <Title>Annexure A</Title>
        <Meta rows={[["Name", v(f.name, "Full name")], ["Title", v(f.designation, "Designation")], ["Effective date", d(f.effectiveDate, "Effective date")]]} />
        <PayTable f={f} withVariable />
        {(f.variableAnnual > 0 || f.revisionTerms.trim()) && (
          <ul className="mx-auto w-[150mm] list-disc space-y-[2mm] pl-[5mm] text-justify text-[9pt]">
            {f.variableAnnual > 0 && <li><b>Note:</b> The variable component above is paid monthly, subject to the targets met as per the deliverables and criteria, which may change from time to time based on the projects and Company policy.</li>}
            {f.revisionTerms.trim() && <li>{f.revisionTerms.trim()}</li>}
          </ul>
        )}
        <SignBlock f={f} a={a} />
      </LetterPage>
    </>
  );
}

function RelievingLetter({ f, a }: { f: Fields; a: Assets }) {
  return (
    <LetterPage>
      <Title>Relieving Letter</Title>
      <p><b>Date:</b> {d(f.date, "Date")}</p>
      <div className="mt-[5mm]">
        <Meta rows={[["Employee name", v(f.name.toUpperCase(), "Full name")], ["Emp. ID", v(f.empId, "Emp. ID")], ["Designation", v(f.designation, "Designation")]]} />
      </div>
      <p>Dear {v(f.salutation.trim() || firstName(f.name), "First name")},</p>
      <div className="mt-[3.2mm] text-justify [&_p+p]:mt-[3.2mm]">
        <p>This is to inform you that your resignation has been accepted by the Company and you are hereby relieved from the services of the Company at the close of business hours on <b>{d(f.lastDay, "Last working day")}</b>.</p>
        <p>We confirm that you worked with the Company as <b>{v(f.designation, "Designation")}</b> from <b>{d(f.joinedOn, "Date of joining")}</b> to <b>{d(f.lastDay, "Last working day")}</b>.</p>
        <p>Kindly note that the confidentiality obligations mentioned in your appointment letter survive your resignation, and you shall continue to comply with them. Among others, you shall not disclose or communicate to any person or entity any information acquired by you while in the Company&rsquo;s service, including information concerning the business, business practices or affairs of the Company or any of its associates, brands, suppliers and customers.</p>
        <p>During your service, we found you to be {v(f.remark, "Remark")}. We wish you all the best in your future endeavours.</p>
      </div>
      <SignBlock f={f} a={a} />
    </LetterPage>
  );
}

function ExperienceCertificate({ f, a }: { f: Fields; a: Assets }) {
  const p = PRONOUNS[f.pronoun];
  const name = f.name.trim();
  const duties = f.duties.trim().replace(/\.$/, "");
  return (
    <LetterPage>
      <p className="text-right"><b>Date:</b> {d(f.date, "Date")}</p>
      <Title>Experience Certificate</Title>
      <p className="text-center text-[9pt] font-semibold tracking-[0.18em] text-[#5b5866]">TO WHOM IT MAY CONCERN</p>
      <div className="mt-[7mm] text-justify text-[10.5pt] leading-[1.75] [&_p+p]:mt-[4mm]">
        <p>
          This is to certify that <b>{name ? `${f.honorific ? `${f.honorific} ` : ""}${name}` : v("", "Full name")}</b>
          {f.empId.trim() ? ` (Emp. ID ${f.empId.trim()})` : ""} was employed with Thyleads Private Limited as <b>{v(f.designation, "Designation")}</b> from <b>{d(f.joinedOn, "Date of joining")}</b> to <b>{d(f.lastDay, "Last working day")}</b>.
        </p>
        {duties && <p>During {p.poss} time with us, {p.poss} responsibilities included {duties}.</p>}
        <p>During this period we found {p.obj} to be {v(f.expRemark, "Remark")}. {p.subj} {f.pronoun === "they" ? "have" : "has"} been relieved of {p.poss} duties.</p>
        <p>We wish {p.obj} every success in {p.poss} future endeavours.</p>
      </div>
      <SignBlock f={f} a={a} />
    </LetterPage>
  );
}

function InternshipCertificate({ f, a }: { f: Fields; a: Assets }) {
  const p = PRONOUNS[f.pronoun];
  const program = f.program.trim();
  const article = /^[aeiou]/i.test(program) ? "an" : "a";
  const fullName = `${f.honorific ? `${f.honorific} ` : ""}${f.name.trim()}`;
  return (
    <Sheet landscape>
      <div className="absolute inset-0 bg-[#FCFAF6]" />
      <div className="absolute inset-[8mm] border-[0.6mm] border-[#2B1A55]" />
      <div className="absolute inset-[10mm] border-[0.25mm] border-[#6800FF]/50" />
      {["left-[13mm] top-[13mm] border-l-[0.6mm] border-t-[0.6mm]", "right-[13mm] top-[13mm] border-r-[0.6mm] border-t-[0.6mm]", "left-[13mm] bottom-[13mm] border-l-[0.6mm] border-b-[0.6mm]", "right-[13mm] bottom-[13mm] border-r-[0.6mm] border-b-[0.6mm]"].map((c) => (
        <span key={c} className={`absolute h-[9mm] w-[9mm] border-solid border-[#6800FF] ${c}`} />
      ))}

      <div className="relative flex h-full flex-col items-center px-[34mm] pt-[20mm] text-center">
        <div className="flex items-center gap-[2.5mm]">
          <Mark className="h-[9mm] w-[9mm] text-[#6800FF]" />
          <span className="text-[17pt] font-semibold tracking-[-0.01em] text-[#2B1A55]">Thyleads</span>
        </div>

        <p className="mt-[9mm] text-[9pt] font-medium tracking-[0.42em] text-[#6800FF]">CERTIFICATE OF</p>
        <h1 className="mt-[1mm] font-[family-name:Cormorant_Garamond,serif] text-[38pt] font-semibold leading-none tracking-[0.02em] text-[#2B1A55]">Internship</h1>

        <div className="mt-[6mm] flex items-center gap-[3mm] text-[#6800FF]">
          <span className="h-px w-[18mm] bg-current opacity-60" />
          <span className="h-[1.6mm] w-[1.6mm] rotate-45 bg-current" />
          <span className="h-px w-[18mm] bg-current opacity-60" />
        </div>

        <p className="mt-[6mm] text-[10.5pt] text-[#5b5866]">This is to certify that</p>
        <p className="mt-[3mm] font-[family-name:Cormorant_Garamond,serif] text-[30pt] font-semibold italic leading-[1.1] text-[#1d1b24]">
          {f.name.trim() ? fullName : <span className="hr-blank not-italic">[Intern name]</span>}
        </p>
        <span className="mt-[2mm] h-[0.3mm] w-[120mm] bg-[#2B1A55]/30" />

        <p className="mt-[5mm] max-w-[190mm] text-[11pt] leading-[1.7] text-[#34313d]">
          has successfully completed an internship as {program ? article : "a"} <b className="font-semibold text-[#1d1b24]">{v(program, "Role")}</b> at Thyleads Private Limited,
          from <b className="font-semibold text-[#1d1b24]">{d(f.fromDate, "Start date", plainDate)}</b> to <b className="font-semibold text-[#1d1b24]">{d(f.toDate, "End date", plainDate)}</b>.
        </p>
        <p className="mt-[3mm] max-w-[175mm] text-[9.5pt] leading-[1.7] text-[#5b5866]">
          {p.subj} took a keen interest in the work assigned and completed it successfully. During the internship we found {p.obj} to be {v(f.qualities, "Qualities")}.
          {" "}We wish {p.obj} every success in {p.poss} future endeavours.
        </p>

        <div className="mt-auto mb-[19mm] grid w-full grid-cols-3 items-end">
          <div className="text-left text-[8.5pt] leading-[1.7] text-[#5b5866]">
            <p><span className="text-[#8a8794]">Date of issue</span><br /><b className="font-semibold text-[#1d1b24]">{d(f.date, "Date", plainDate)}</b></p>
            {f.certNo.trim() && <p className="mt-[2mm]"><span className="text-[#8a8794]">Certificate no.</span><br /><b className="font-semibold text-[#1d1b24]">{f.certNo.trim()}</b></p>}
          </div>
          <div className="flex justify-center">
            {a.stamp && <img src={a.stamp} alt="" className="h-[27mm] opacity-90" />}
          </div>
          <div className="flex flex-col items-end">
            <div className="flex h-[17mm] items-end">
              {a.signature && <img src={a.signature} alt="" className="h-[15mm]" />}
            </div>
            <div className="w-[58mm] border-t border-[#2B1A55]/40 pt-[1.5mm] text-center">
              <p className="text-[10pt] font-semibold text-[#1d1b24]">{v(f.signer, "Signatory")}</p>
              <p className="text-[8.5pt] text-[#5b5866]">{v(f.signerTitle, "Title")}, Thyleads Private Limited</p>
            </div>
          </div>
        </div>
      </div>

      <p className="absolute inset-x-0 bottom-[11.5mm] text-center text-[6.8pt] tracking-[0.04em] text-[#8a8794]">
        www.thyleads.com · sales@thyleads.com · CIN {CIN}
      </p>
    </Sheet>
  );
}

export function isLandscape(kind: DocKind) {
  return kind === "internship";
}

export function DocumentPages({ kind, f, a }: { kind: DocKind; f: Fields; a: Assets }) {
  switch (kind) {
    case "offer": return <OfferLetter f={f} a={a} />;
    case "promotion": return <PromotionLetter f={f} a={a} />;
    case "revision": return <RevisionLetter f={f} a={a} />;
    case "relieving": return <RelievingLetter f={f} a={a} />;
    case "experience": return <ExperienceCertificate f={f} a={a} />;
    case "internship": return <InternshipCertificate f={f} a={a} />;
    default: return null;
  }
}
