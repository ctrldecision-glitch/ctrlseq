import * as React from "react"

type ImageValue = string | { src?: string; url?: string }
type Props = {
    beforeDesktop?: ImageValue
    beforeMobile?: ImageValue
    afterDesktop?: ImageValue
    afterMobile?: ImageValue
    style?: React.CSSProperties
}

const styles =
    "\n@font-face{font-family:'DIAG Case Study Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-weight:400;font-display:block}\n@font-face{font-family:'DIAG Case Study Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-weight:400;font-display:block}\n.diag-case-study{color-scheme:dark;--diag-bg:#171816;--diag-text:#eeece6;--diag-secondary:#a6a49d;--diag-brass:#a68a5b;--diag-divider:#353631;--diag-gutter:clamp(20px,4cqw,64px);--diag-font:'DIAG Geist','DIAG Case Study Sans',Geist,Arial,sans-serif;--diag-serif:'DIAG Instrument','DIAG Case Study Serif','Instrument Serif',Georgia,serif}\n.diag-case-study,.diag-case-study *{box-sizing:border-box}.diag-case-study{margin:0;background:var(--diag-bg);color:var(--diag-text);font-family:var(--diag-font)}\n.diag-case-study [hidden]{display:none!important}\n.diag-case-study{padding-top:clamp(56px,9cqw,120px)}\n.diag-case-study .comparison-header{max-width:1328px;margin:0 auto;padding:0 var(--diag-gutter) 40px}\n.diag-case-study h1{max-width:1100px;margin:0 0 40px;font-family:var(--diag-serif);font-weight:400;font-size:clamp(36px,4cqw,48px);line-height:1.12;letter-spacing:-.026em}\n\n\n\n\n.diag-case-study .pricing-image{display:block;max-width:1200px;margin:0 auto;color:inherit}\n.diag-case-study .pricing-image img{display:block;width:100%;height:auto}\n.diag-case-study .diag-central{width:100%;max-width:1328px;margin-inline:auto;padding:clamp(56px,9cqw,140px) var(--diag-gutter);background:var(--diag-bg)}\n.diag-case-study .diag-editorial{max-width:740px;margin:0;font-size:18px;line-height:1.6;letter-spacing:-.1px;color:var(--diag-secondary)}\n.diag-case-study .diag-editorial p{margin:0}\n.diag-case-study .diag-editorial .diag-label{color:var(--diag-brass);font-size:12px;font-weight:500;line-height:1.4;text-transform:uppercase;letter-spacing:1.8px;margin-bottom:12px}\n.diag-case-study .diag-editorial h2{margin:0 0 24px;color:var(--diag-text);font-family:var(--diag-serif);font-size:clamp(26px,4cqw,44px);font-weight:400;letter-spacing:-.026em;line-height:1.2}\n.diag-case-study .diag-editorial h3{margin:20px 0 0;color:var(--diag-text);font:500 18px/1.6 var(--diag-font);letter-spacing:-.1px}\n.diag-case-study .diag-editorial ul{margin:12px 0;padding-inline-start:1.25em;list-style:disc}\n.diag-case-study .diag-editorial .diag-central-closing{margin-top:24px;padding-top:24px;border-top:1px solid var(--diag-divider);color:var(--diag-text)}\n.diag-case-study .resolved-answers{margin-top:20px}.diag-case-study .resolved-answers p+p{margin-top:20px}.diag-case-study .resolved-answers strong{font-weight:500;color:var(--diag-text)}\n.diag-case-study .case-explore{max-width:1328px;margin:0 auto;padding:0 var(--diag-gutter) clamp(56px,9cqw,140px)}\n.diag-case-study .case-explore .diag-label{margin-bottom:24px}\n.diag-case-study .explore-row{display:grid;grid-template-columns:minmax(0,1fr) 16px;gap:24px;align-items:start;padding:24px 0;border-top:1px solid var(--diag-divider);color:inherit;text-decoration:none}\n.diag-case-study .explore-row:last-child{border-bottom:1px solid var(--diag-divider)}\n.diag-case-study .explore-row .explore-title{margin:0 0 6px;color:var(--diag-text);font:500 18px/1.6 var(--diag-font);letter-spacing:-.1px}\n.diag-case-study .explore-row svg{width:16px;height:16px;margin-top:6px;color:var(--diag-secondary)}\n@container(max-width:767px){.diag-case-study .comparison-header{padding-bottom:28px}.diag-case-study h1{margin-bottom:32px}.diag-case-study .pricing-image{margin-inline:20px}.diag-case-study .diag-central{padding-block:64px 80px}}\n\n\n@font-face{font-family:'DIAG Case Study Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RruMImpna.woff2') format('woff2');font-weight:500;font-display:block}\n\n.diag-case-study{container-type:inline-size;min-width:0;width:100%;padding-top:0}.diag-case-study .framer-case-inner{padding-top:clamp(56px,9cqw,120px)}\n.diag-case-study .pricing-mobile{display:none}\n@container(max-width:767px){.diag-case-study .has-mobile .pricing-desktop{display:none}.diag-case-study .has-mobile .pricing-mobile{display:block}}\n\n@container(min-width:1101px){.diag-case-study .comparison-header,.diag-case-study .diag-central,.diag-case-study .case-explore{max-width:none;padding-left:120px;padding-right:120px}}\n@container(min-width:768px) and (max-width:1100px){.diag-case-study .comparison-header,.diag-case-study .diag-central,.diag-case-study .case-explore{max-width:none;padding-left:64px;padding-right:64px}}\n\n@container(max-width:767px){.diag-case-study .comparison-header,.diag-case-study .diag-central,.diag-case-study .case-explore{max-width:none;padding-left:24px;padding-right:24px}}\n@container(max-width:359px){.diag-case-study .comparison-header,.diag-case-study .diag-central,.diag-case-study .case-explore{padding-left:20px;padding-right:20px}}\n\n/* LOCKED: pricing images share the complete editorial grid. */\n.diag-case-study .pricing-image{width:100%;max-width:none;margin-inline:0;padding-left:120px;padding-right:120px}\n@container(min-width:768px) and (max-width:1100px){.diag-case-study .pricing-image{padding-left:64px;padding-right:64px}}\n@container(max-width:767px){.diag-case-study .pricing-image{padding-left:24px;padding-right:24px}}\n@container(max-width:359px){.diag-case-study .pricing-image{padding-left:20px;padding-right:20px}}\n\n.diag-case-study .flow-version-label{margin:0;padding:0 0 14px;border-bottom:1px solid var(--diag-divider);color:var(--diag-secondary);font:500 12px/1.4 var(--diag-font);letter-spacing:1.8px;text-transform:uppercase}\n.diag-case-study .pricing-image img{max-width:100%;min-width:0;object-fit:contain}\n\n.diag-case-study [id$=\"-before-panel\"] .pricing-desktop{aspect-ratio:auto 5540 / 4456}\n.diag-case-study [id$=\"-before-panel\"] .pricing-mobile{aspect-ratio:auto 1312 / 2584}\n.diag-case-study [id$=\"-after-panel\"] .pricing-desktop{aspect-ratio:auto 5540 / 3512}\n.diag-case-study [id$=\"-after-panel\"] .pricing-mobile{aspect-ratio:auto 1500 / 4728}\n"

function imageURL(value?: ImageValue): string {
    return typeof value === "string"
        ? value.trim()
        : value?.src || value?.url || ""
}

function SafeImage({
    source,
    fallback,
    className,
    alt,
}: {
    source?: ImageValue
    fallback?: ImageValue
    className: string
    alt: string
}) {
    const primary = imageURL(source)
    const backup = imageURL(fallback)
    const [failedURL, setFailedURL] = React.useState("")
    const current = primary && failedURL !== primary ? primary : backup
    if (!current) return null
    return (
        <img
            className={className}
            src={current}
            alt={alt}
            decoding="async"
            onError={() => {
                if (current === primary && backup && backup !== primary)
                    setFailedURL(primary)
            }}
        />
    )
}

function PricingImage({
    desktop,
    mobile,
    alt,
}: {
    desktop?: ImageValue
    mobile?: ImageValue
    alt: string
}) {
    const hasMobile = Boolean(imageURL(mobile))
    if (!imageURL(desktop) && !hasMobile) return null
    return (
        <div className={"pricing-image" + (hasMobile ? " has-mobile" : "")}>
            <SafeImage
                className="pricing-desktop"
                source={desktop}
                fallback={mobile}
                alt={alt}
            />
            {hasMobile && (
                <SafeImage
                    className="pricing-mobile"
                    source={mobile}
                    fallback={desktop}
                    alt={alt}
                />
            )}
        </div>
    )
}

export default function DIAGBeforeAfter(props: Props) {
    const id = "diag-" + React.useId().replace(/:/g, "")
    return (
        <section className="diag-case-study" style={props.style}>
            <style dangerouslySetInnerHTML={{ __html: styles }} />
            <style>{`
                .diag-case-study .pricing-image img.pricing-mobile {
                    display: none;
                }
                @container (max-width: 767px) {
                    .diag-case-study .has-mobile img.pricing-mobile {
                        display: block;
                    }
                }
                .diag-case-study [id$="-before-panel"] .pricing-mobile {
                    aspect-ratio: 1277 / 2584;
                    object-fit: contain;
                }
                @container (max-width: 767px) {
                    .diag-case-study [id$="-after-panel"] .pricing-mobile {
                        width: calc(100% + 48px);
                        max-width: none;
                        margin-inline: -24px;
                        aspect-ratio: 375.2 / 1182.2626;
                        object-fit: contain;
                    }
                }
                @container (max-width: 359px) {
                    .diag-case-study [id$="-after-panel"] .pricing-mobile {
                        width: calc(100% + 40px);
                        margin-inline: -20px;
                    }
                }
            `}</style>
            <div className="framer-case-inner">
                <header className="comparison-header">
                    <h1>Same offer. Same price. Different path to yes.</h1>
                    <p className="flow-version-label" id={id + "-before-label"}>
                        BEFORE
                    </p>
                </header>
                <section
                    id={id + "-before-panel"}
                    aria-labelledby={id + "-before-label"}
                >
                    <PricingImage
                        desktop={props.beforeDesktop}
                        mobile={props.beforeMobile}
                        alt="Original Business Coaching Packages section, including the complete $3,000 three-month coaching package."
                    />
                    <div className="diag-central">
                        <article className="diag-editorial">
                            <p className="diag-label">CENTRAL DECISION BREAK</p>
                            <h2>
                                The price arrives before the reasons to pay it
                            </h2>
                            <p>
                                At $3,000 the buyer knows what's in the package.
                                They can't tell what it's worth.
                            </p>
                            <h3>Two answers arrive too late:</h3>
                            <ul>
                                <li>Detailed financial proof.</li>
                                <li>Help putting the plan into practice.</li>
                            </ul>
                            <h3>Two answers never become clear:</h3>
                            <ul>
                                <li>The financial cost of waiting.</li>
                                <li>The expected three-month outcome.</li>
                            </ul>
                            <p className="diag-central-closing">
                                A buyer who can't judge the value doesn't say
                                no. They say "later."
                            </p>
                        </article>
                    </div>
                </section>
                <section
                    id={id + "-after-panel"}
                    aria-labelledby={id + "-after-label"}
                >
                    <header className="comparison-header">
                        <p
                            className="flow-version-label"
                            id={id + "-after-label"}
                        >
                            AFTER
                        </p>
                    </header>
                    <PricingImage
                        desktop={props.afterDesktop}
                        mobile={props.afterMobile}
                        alt="Redesigned 3-Month Coaching section with the $3,000 investment, strategy session context, and complete coaching inclusions."
                    />
                    <div className="diag-central">
                        <article className="diag-editorial">
                            <p className="diag-label">
                                CENTRAL DECISION RESOLVED
                            </p>
                            <h2>The reasons to pay arrive before the price</h2>
                            <p>
                                Four answers are now established before the
                                $3,000 investment:
                            </p>
                            <div className="resolved-answers">
                                <p>
                                    <strong>Cost of waiting:</strong> Missing
                                    two $1,000 clients per month means $6,000 in
                                    missed revenue over three months.
                                </p>
                                <p>
                                    <strong>Expected outcome:</strong> A
                                    repeatable way to attract clients and charge
                                    prices that make the work worthwhile.
                                </p>
                                <p>
                                    <strong>Implementation support:</strong> Six
                                    defined steps with feedback between
                                    sessions.
                                </p>
                                <p>
                                    <strong>Financial proof:</strong> BloomDance
                                    achieved 2.5× revenue in the first month and
                                    4× overall.
                                </p>
                            </div>
                        </article>
                    </div>
                </section>
                <section
                    className="case-explore"
                    aria-labelledby={id + "-explore-label"}
                >
                    <div className="diag-editorial">
                        <p id={id + "-explore-label"} className="diag-label">
                            EXPLORE THE CASE STUDY
                        </p>
                        {/* Add href and remove aria-disabled when each destination is ready. */}
                        <a
                            className="explore-row"
                            role="link"
                            aria-disabled="true"
                        >
                            <div>
                                <h3 className="explore-title">
                                    Read the full diagnosis
                                </h3>
                                <p>
                                    See where and why the original decision
                                    sequence breaks.
                                </p>
                            </div>
                            <svg
                                viewBox="0 0 16 16"
                                fill="none"
                                aria-hidden="true"
                            >
                                <path
                                    d="M3.5 12.5 12.5 3.5M3.5 3.5h9v9"
                                    stroke="currentColor"
                                    strokeWidth="1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            </svg>
                        </a>
                        <a
                            className="explore-row"
                            role="link"
                            aria-disabled="true"
                        >
                            <div>
                                <h3 className="explore-title">
                                    Experience the rebuilt page
                                </h3>
                                <p>
                                    See what buyers see before they're asked to
                                    decide.
                                </p>
                            </div>
                            <svg
                                viewBox="0 0 16 16"
                                fill="none"
                                aria-hidden="true"
                            >
                                <path
                                    d="M3.5 12.5 12.5 3.5M3.5 3.5h9v9"
                                    stroke="currentColor"
                                    strokeWidth="1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            </svg>
                        </a>
                    </div>
                </section>
            </div>
        </section>
    )
}
