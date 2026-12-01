import * as React from "react"
import { RenderTarget } from "framer"

type NarrativeProps = { style?: React.CSSProperties; animate?: boolean }

function NarrativeSection({ style, animate = true }: NarrativeProps) {
    const sectionRef = React.useRef<HTMLElement>(null)
    const headingId = React.useId()

    React.useEffect(() => {
        const section = sectionRef.current
        if (!section || !animate) return
        const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
        if (preference.matches || !("IntersectionObserver" in window)) return
        const beats = Array.from(
            section.querySelectorAll<HTMLElement>("[data-diag-beat]")
        )
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue
                    entry.target.removeAttribute("data-diag-pending")
                    observer.unobserve(entry.target)
                }
            },
            { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
        )

        let frame = 0
        const arm = () => {
            frame = requestAnimationFrame(() => {
                if (preference.matches) return
                for (const beat of beats) {
                    // Content already in view remains visible. Only upcoming beats
                    // reveal on entry; without JavaScript, all copy is visible.
                    if (
                        beat.getBoundingClientRect().top <
                        window.innerHeight * 0.92
                    )
                        continue
                    beat.setAttribute("data-diag-pending", "")
                    observer.observe(beat)
                }
            })
        }
        if (document.readyState === "complete") arm()
        else window.addEventListener("pageshow", arm, { once: true })
        const showAll = () => {
            observer.disconnect()
            for (const beat of beats) beat.removeAttribute("data-diag-pending")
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
            className="diag-narrative"
            style={{ ...style, height: "auto" }}
            aria-labelledby={headingId}
        >
            <style dangerouslySetInnerHTML={{ __html: narrativeCss }} />
            <div className="diag-narrative__recognition">
                <h2
                    id={headingId}
                    data-diag-beat
                    className="diag-narrative__statement"
                >
                    <span className="diag-narrative__line">
                        Right now, many visitors read your offer,{" "}
                    </span>
                    <span className="diag-narrative__line">
                        can’t see why the decision makes sense,{" "}
                    </span>
                    <span className="diag-narrative__line">and leave.</span>
                </h2>
            </div>

            <div className="diag-narrative__effort">
                <p data-diag-beat className="diag-narrative__quiet">
                    <span className="diag-narrative__line">
                        You wrote the posts. You sent the DMs.{" "}
                    </span>
                    <span className="diag-narrative__line">
                        You got them to your booking page.
                    </span>
                </p>
                <p data-diag-beat className="diag-narrative__failure">
                    <span className="diag-narrative__line">
                        Your page gives them no clear reason{" "}
                    </span>
                    <span className="diag-narrative__line">
                        to <em>decide now.</em>
                    </span>
                </p>
            </div>

            <div className="diag-narrative__repetition">
                <p data-diag-beat className="diag-narrative__next">
                    Next month, new visitors arrive.
                </p>
                <p data-diag-beat className="diag-narrative__price">
                    They reach the same price.
                </p>
                <p data-diag-beat className="diag-narrative__last">
                    <span className="diag-narrative__closing-line">
                        Many leave{" "}
                    </span>
                    <span className="diag-narrative__closing-line">
                        the same way.
                    </span>
                </p>
            </div>
        </section>
    )
}

const narrativeCss = `
@font-face{font-family:'DIAG Narrative Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Narrative Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zATjnTNgNq55w.woff2') format('woff2');font-style:italic;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Narrative Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.diag-narrative{box-sizing:border-box;position:relative;width:100%;padding:136px clamp(32px,8.333vw,160px) 144px;background:#171816;color:#EEECE6}
.diag-narrative *{box-sizing:border-box}
.diag-narrative h2,.diag-narrative p{margin:0;font-weight:400;text-align:left}
.diag-narrative__statement,.diag-narrative__failure,.diag-narrative__last{font-family:'DIAG Instrument','DIAG Narrative Serif','Instrument Serif',Georgia,serif}
.diag-narrative__statement{max-width:940px;font-size:clamp(42px,3.72vw,56px);line-height:1.18;letter-spacing:-.024em}
.diag-narrative__line{display:block}
.diag-narrative__closing-line{display:contents}
.diag-narrative__effort{margin-top:128px}
.diag-narrative__quiet,.diag-narrative__next,.diag-narrative__price{font-family:'DIAG Geist','DIAG Narrative Sans',Geist,Arial,sans-serif}
.diag-narrative__quiet{max-width:605px;color:#A6A49D;font-size:20px;line-height:1.6;letter-spacing:-.2px;text-wrap:pretty}
.diag-narrative .diag-narrative__failure{margin-top:30px;max-width:890px;font-size:clamp(42px,4vw,60px);line-height:1.13;letter-spacing:-.025em}
.diag-narrative__failure em{color:#A68A5B;font-weight:400;white-space:nowrap}
.diag-narrative__repetition{margin-top:152px}
.diag-narrative__next{max-width:640px;color:#A6A49D;font-size:22px;line-height:1.5;letter-spacing:-.2px}
.diag-narrative .diag-narrative__price{margin-top:40px;font-size:24px;line-height:1.45;letter-spacing:-.3px}
.diag-narrative .diag-narrative__last{margin-top:68px;max-width:1000px;font-size:clamp(56px,5.65vw,84px);line-height:1.06;letter-spacing:-.03em}
.diag-narrative [data-diag-beat]{opacity:1;transform:translateY(0);transition:opacity .65s ease,transform .65s cubic-bezier(.22,1,.36,1)}
.diag-narrative [data-diag-pending]{opacity:0;transform:translateY(8px)}
@media(max-width:1100px) and (min-width:768px){.diag-narrative{padding-top:112px;padding-bottom:120px}.diag-narrative__effort{margin-top:104px}.diag-narrative__repetition{margin-top:120px}}
@media(max-width:767px){
 .diag-narrative{padding:72px 24px 80px}
 .diag-narrative__line{display:contents}
 .diag-narrative__closing-line{display:block}
 .diag-narrative__statement{font-size:clamp(30px,8.7vw,36px);line-height:1.2;letter-spacing:-.02em}
 .diag-narrative__effort{margin-top:64px}
 .diag-narrative__quiet{max-width:100%;font-size:17px;line-height:1.6;letter-spacing:-.1px}
 .diag-narrative .diag-narrative__failure{margin-top:24px;font-size:clamp(34px,9.75vw,40px);line-height:1.15;letter-spacing:-.023em}
 .diag-narrative__repetition{margin-top:80px}
 .diag-narrative__next{font-size:18px;line-height:1.5}
 .diag-narrative .diag-narrative__price{margin-top:28px;font-size:20px;line-height:1.45;letter-spacing:-.2px}
 .diag-narrative .diag-narrative__last{margin-top:40px;font-size:clamp(46px,12.8vw,58px);line-height:1.06;letter-spacing:-.026em}
 .diag-narrative [data-diag-pending]{transform:translateY(6px)}
}
@media(max-width:359px){.diag-narrative{padding-right:20px;padding-left:20px}}
@media(prefers-reduced-motion:reduce){.diag-narrative [data-diag-beat],.diag-narrative [data-diag-pending]{opacity:1!important;transform:none!important;transition:none!important}}
`

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 1200
export default function DIAGNarrative(props: NarrativeProps) {
    return (
        <NarrativeSection
            {...props}
            animate={
                RenderTarget.current() !== RenderTarget.canvas &&
                props.animate !== false
            }
        />
    )
}
