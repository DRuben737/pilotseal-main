import Link from 'next/link';
import CopyTemplateButton from '@/components/endorsements/CopyTemplateButton';

export const metadata = {
  title: 'Solo Cross-Country Endorsement | FAA § 61.93 | PilotSeal',
  description: 'Solo cross-country training and proficiency endorsement template (AC 61-65K A.9; 14 CFR § 61.93(c)(1) and (2)).',
};

export default function SoloCrossCountryPage() {
  const endorsementText = `I certify that [Student Name] has received the required solo cross-country training. I find they have met the applicable requirements of 14 CFR § 61.93 and are proficient to make solo cross-country flights in a [Make/Model] aircraft, [Aircraft Category].

Date: [Date]
[Instructor Name] [Instructor Cert Number] RE [Instructor Recent Experience End Date]`;

  return (
    <main className="page-shell page-endorsement px-3">
      <div className="site-shell page-stack space-y-8">
        {/* Hero Section */}
        <section className="hero-panel hero-endorsement overflow-hidden px-6 py-7 sm:px-8 sm:py-9">
          <div className="reading-rail">
            <p className="eyebrow">Solo cross-country endorsement</p>
            <h1 className="display-title mt-4 max-w-3xl text-3xl font-semibold leading-tight text-[var(--foreground)] sm:text-4xl">
              Solo Cross-Country Endorsement
            </h1>
            <p className="copy-muted mt-3 max-w-2xl leading-7">
              This training and proficiency endorsement (AC 61-65K A.9) documents a student pilot&apos;s completion of required cross-country training and demonstrated proficiency for a specific aircraft category and make/model under 14 CFR § 61.93(c)(1) and (2). It is not, by itself, approval for a specific flight.
            </p>
          </div>
        </section>

        {/* Copyable Template Block */}
        <section className="template-section section-panel px-6 py-8 sm:px-8 sm:py-10">
          <div className="reading-rail max-w-2xl">
            <h2 className="section-title text-2xl font-semibold mb-6">
              FAA Solo Cross-Country Endorsement
            </h2>

            <div className="template-wrapper mb-6 p-6 bg-[var(--surface-secondary)] rounded-lg border border-[var(--border)]">
              <pre className="template-text whitespace-pre-wrap break-words text-sm leading-relaxed font-mono text-[var(--foreground)]">
                {endorsementText}
              </pre>
            </div>

            <div className="action-group flex flex-col gap-3 sm:flex-row">
              <CopyTemplateButton text={endorsementText} className="primary-button flex-1 sm:flex-none" />
              <Link
                href="/tools/endorsement-generator?type=solo-cross-country"
                className="secondary-button flex-1 sm:flex-none text-center"
              >
                Generate with PilotSeal →
              </Link>
            </div>
          </div>
        </section>

        {/* Explanation */}
        <section className="content-section section-panel px-6 py-8 sm:px-8 sm:py-10">
          <div className="reading-rail max-w-2xl">
            <h2 className="section-title text-2xl font-semibold mb-4">When You Need This Endorsement</h2>
            <div className="space-y-4">
              <p className="copy-muted leading-7">
                Under § 61.93(a), except as provided in paragraph (b), a student pilot must meet the applicable cross-country requirements before a solo cross-country flight, a solo flight more than 25 NM from the departure airport, or a solo landing at another location.
              </p>
              <p className="copy-muted leading-7">
                Before signing A.9, the authorized instructor must confirm completion of the applicable cross-country training and demonstrated proficiency. Identify the aircraft category and specific make/model. The student also needs a current solo endorsement for that make/model under § 61.87.
              </p>
              <p className="copy-muted leading-7">
                For each solo cross-country flight, an authorized instructor must also review the student&apos;s planning and preparation and issue the separate flight-specific endorsement under § 61.93(c)(3) (AC 61-65K A.10), subject to the exception below. The instructor must satisfy the requirements in § 61.93(d).
              </p>
              <p className="copy-muted leading-7">
                Section 61.93(b)(2) (A.11) permits repeated flights on an endorsed route to an airport within 50 NM of departure without a new endorsement for every flight, provided all conditions are met. The general cross-country endorsement and current solo endorsement are still required. Section 61.93(b)(1) (A.8) separately permits endorsed takeoff and landing practice at another airport within 25 NM of the airport where the student normally receives training when its conditions are met.
              </p>
            </div>
          </div>
        </section>

        {/* FAA Reference */}
        <section className="reference-section section-panel px-6 py-8 sm:px-8 sm:py-10">
          <div className="reading-rail max-w-2xl">
            <h2 className="section-title text-2xl font-semibold mb-6">FAA Reference</h2>
            <ul className="space-y-4">
              <li className="reference-item">
                <p className="font-semibold text-[var(--foreground)]">
                  <a href="https://www.ecfr.gov/current/title-14/section-61.93" className="link-accent hover:underline">14 CFR § 61.93</a>
                </p>
                <p className="copy-muted text-sm mt-1">Paragraph (c)(1) and (2): category and make/model endorsements; (c)(3) and (d): flight-specific approval and instructor responsibilities; (b): limited exceptions.</p>
              </li>
              <li className="reference-item">
                <p className="font-semibold text-[var(--foreground)]">
                  <a href="https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_61-65K.pdf#page=41" className="link-accent hover:underline">AC 61-65K</a>
                </p>
                <p className="copy-muted text-sm mt-1">Appendix A.8 through A.11: nearby airport practice, cross-country proficiency, individual flight planning, and repeated-route endorsements.</p>
              </li>
            </ul>
          </div>
        </section>

        {/* Related Endorsements */}
        <section className="related-section section-panel px-6 py-8 sm:px-8 sm:py-10">
          <div className="reading-rail max-w-2xl">
            <h2 className="section-title text-2xl font-semibold mb-6">Related Endorsements</h2>
            <ul className="space-y-3">
              <li>
                <Link href="/endorsements/solo-flight-initial" className="link-accent font-semibold hover:underline">
                  Solo Flight Endorsement →
                </Link>
              </li>
              <li>
                <Link href="/endorsements/solo-cross-country-day" className="link-accent font-semibold hover:underline">
                  Solo Cross-Country Day-of-Flight Endorsement →
                </Link>
              </li>
              <li>
                <Link href="/tools/endorsement-generator" className="link-accent font-semibold hover:underline">
                  Full Endorsement Generator →
                </Link>
              </li>
            </ul>
          </div>
        </section>

        {/* Final CTA */}
        <section className="cta-section section-panel px-6 py-8 sm:px-8 sm:py-10 bg-[var(--surface-accent-soft)]">
          <div className="reading-rail max-w-2xl text-center">
            <h2 className="section-title text-2xl font-semibold mb-3">
              Generate This Endorsement Instantly
            </h2>
            <p className="copy-muted mb-6 leading-7">
              PilotSeal helps instructors prepare and format endorsement wording. The authorized instructor must verify the student&apos;s training, proficiency, current endorsements, and applicable flight requirements before signing.
            </p>
            <Link
              href="/tools/endorsement-generator?type=solo-cross-country"
              className="primary-button inline-block"
            >
              Open Endorsement Generator →
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
