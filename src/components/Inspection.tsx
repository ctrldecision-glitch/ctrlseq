import * as React from "react"
import { RenderTarget } from "framer"

type InspectionProps = { style?: React.CSSProperties; animate?: boolean }

function InspectionSection({ style, animate = true }: InspectionProps) {
    const sectionRef = React.useRef<HTMLElement>(null)
    const headingId = React.useId()

    React.useEffect(() => {
        const section = sectionRef.current
        if (!section || !animate) return
        const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
        if (preference.matches || !("IntersectionObserver" in window)) return
        const parts = Array.from(
            section.querySelectorAll<HTMLElement>("[data-inspection-reveal]")
        )
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue
                    entry.target.removeAttribute("data-inspection-pending")
                    observer.unobserve(entry.target)
                }
            },
            { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
        )
        let frame = 0
        const arm = () => {
            frame = requestAnimationFrame(() => {
                if (preference.matches) return
                for (const part of parts) {
                    if (
                        part.getBoundingClientRect().top <
                        window.innerHeight * 0.92
                    )
                        continue
                    part.setAttribute("data-inspection-pending", "")
                    observer.observe(part)
                }
            })
        }
        if (document.readyState === "complete") arm()
        else window.addEventListener("pageshow", arm, { once: true })
        const showAll = () => {
            observer.disconnect()
            for (const part of parts)
                part.removeAttribute("data-inspection-pending")
        }
        preference.addEventListener("change", showAll)
        return () => {
            cancelAnimationFrame(frame)
            window.removeEventListener("pageshow", arm)
            showAll()
            preference.removeEventListener("change", showAll)
        }
    }, [animate])

    return (
        <section
            ref={sectionRef}
            className="diag-inspection"
            style={{ ...style, height: "auto" }}
            aria-labelledby={headingId}
        >
            <style dangerouslySetInnerHTML={{ __html: inspectionCss }} />
            <div className="diag-inspection__spread">
                <div className="diag-inspection__intro" data-inspection-reveal>
                    <h2 id={headingId} className="diag-inspection__heading">
                        <span>Check your own page </span>
                        <span>in 60 seconds:</span>
                    </h2>
                    <div className="diag-inspection__instructions">
                        <p>
                            Scroll to where you ask visitors to book or apply.
                        </p>
                        <p>Look at everything above it.</p>
                    </div>
                </div>
                <p className="diag-inspection__question" data-inspection-reveal>
                    <span>Is there one line that shows </span>
                    <span>what staying where they are </span>
                    <span>
                        <em>costs them</em>, in a number,{" "}
                    </span>
                    <span>a time frame, or a concrete loss?</span>
                </p>
            </div>
        </section>
    )
}

const inspectionCss = `
@font-face{font-family:'DIAG Inspection Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Inspection Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.diag-inspection{position:relative;box-sizing:border-box;width:100%;padding:24px clamp(32px,8.333vw,160px) 128px;background:#171816;color:#EEECE6}
.diag-inspection *{box-sizing:border-box}
.diag-inspection__spread{display:grid;grid-template-columns:minmax(0,.38fr) minmax(0,.62fr);column-gap:clamp(48px,6.85vw,96px);padding-top:72px;border-top:1px solid #353631}
.diag-inspection h2,.diag-inspection p{margin:0;text-align:left;font-weight:400}
.diag-inspection__heading,.diag-inspection__question{font-family:'DIAG Instrument','DIAG Inspection Serif','Instrument Serif',Georgia,serif}
.diag-inspection__heading{max-width:360px;font-size:clamp(30px,2.57vw,38px);line-height:1.16;letter-spacing:-.02em}
.diag-inspection__heading>span,.diag-inspection__question>span{display:block}
.diag-inspection__instructions{max-width:310px;margin-top:34px;font-family:'DIAG Geist','DIAG Inspection Sans',Geist,Arial,sans-serif;font-size:18px;line-height:1.6;letter-spacing:-.1px;color:#A6A49D}
.diag-inspection .diag-inspection__instructions p+p{margin-top:22px}
.diag-inspection .diag-inspection__question{align-self:start;max-width:660px;border-left:1px solid #A68A5B;padding-left:32px;font-size:clamp(34px,3.14vw,46px);line-height:1.22;letter-spacing:-.017em}
.diag-inspection__question em{font-style:normal;color:#A68A5B;white-space:nowrap}
.diag-inspection [data-inspection-reveal]{opacity:1;transform:translateY(0);transition:opacity .6s ease,transform .6s cubic-bezier(.22,1,.36,1)}
.diag-inspection .diag-inspection__question[data-inspection-reveal]{transition-delay:.12s}
.diag-inspection [data-inspection-pending]{opacity:0;transform:translateY(6px)}
@media(min-width:768px) and (max-width:1100px){.diag-inspection{padding-bottom:104px}.diag-inspection__spread{column-gap:40px;padding-top:56px}.diag-inspection__heading>span,.diag-inspection__question>span{display:contents}.diag-inspection .diag-inspection__question{padding-left:24px;font-size:clamp(32px,3.6vw,40px)}.diag-inspection__instructions{font-size:17px}}
@media(max-width:767px){
 .diag-inspection{padding:12px 24px 80px}
 .diag-inspection__spread{display:block;padding-top:40px}
 .diag-inspection__heading{max-width:300px;font-size:32px;line-height:1.15;letter-spacing:-.02em}
 .diag-inspection__instructions{max-width:310px;margin-top:24px;font-size:17px;line-height:1.6}
 .diag-inspection .diag-inspection__instructions p+p{margin-top:18px}
 .diag-inspection .diag-inspection__question{margin-top:44px;padding-left:20px;max-width:100%;font-size:clamp(30px,8.2vw,36px);line-height:1.24;letter-spacing:-.012em}
 .diag-inspection__question>span{display:contents}
}
@media(max-width:359px){.diag-inspection{padding-right:20px;padding-left:20px}.diag-inspection__heading{font-size:30px}.diag-inspection .diag-inspection__question{font-size:30px;padding-left:18px}}
@media(prefers-reduced-motion:reduce){.diag-inspection [data-inspection-reveal],.diag-inspection [data-inspection-pending]{opacity:1!important;transform:none!important;transition:none!important}}
`

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 1200
export default function DIAGInspection(props: InspectionProps) {
    return (
        <InspectionSection
            {...props}
            animate={
                RenderTarget.current() !== RenderTarget.canvas &&
                props.animate !== false
            }
        />
    )
}
