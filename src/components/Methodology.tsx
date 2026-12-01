import * as React from "react"
import { RenderTarget } from "framer"

type MethodologyProps = { style?: React.CSSProperties; animate?: boolean }

function MethodologySection({ style, animate = true }: MethodologyProps) {
    const sectionRef = React.useRef<HTMLElement>(null)
    const headingId = React.useId()

    React.useEffect(() => {
        const section = sectionRef.current
        if (!section || !animate) return
        const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
        if (preference.matches || !("IntersectionObserver" in window)) return
        const beats = Array.from(
            section.querySelectorAll<HTMLElement>("[data-methodology-beat]")
        )
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue
                    entry.target.removeAttribute("data-methodology-pending")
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
                    if (
                        beat.getBoundingClientRect().top <
                        window.innerHeight * 0.92
                    )
                        continue
                    beat.setAttribute("data-methodology-pending", "")
                    observer.observe(beat)
                }
            })
        }
        if (document.readyState === "complete") arm()
        else window.addEventListener("pageshow", arm, { once: true })
        const showAll = () => {
            observer.disconnect()
            for (const beat of beats)
                beat.removeAttribute("data-methodology-pending")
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
            className="diag-methodology"
            style={{ ...style, height: "auto" }}
            aria-labelledby={headingId}
        >
            <style dangerouslySetInnerHTML={{ __html: methodologyCss }} />
            <p className="diag-methodology__observation" data-methodology-beat>
                <span className="diag-methodology__finding">
                    Finding a leak is one thing.{" "}
                </span>
                <span className="diag-methodology__knowing">
                    Knowing what to rebuild without creating a new leak is
                    another.
                </span>
            </p>
            <div className="diag-methodology__method">
                <h2
                    id={headingId}
                    className="diag-methodology__heading"
                    data-methodology-beat
                >
                    <span>How I rebuild </span>
                    <span>the decision sequence</span>
                </h2>
                <div className="diag-methodology__body">
                    <p
                        className="diag-methodology__explanation"
                        data-methodology-beat
                    >
                        I read your page in the order your buyer does, identify
                        where answers arrive too late, and rebuild the decision
                        sequence so buyers get the information they need before
                        they're asked to act.
                    </p>
                </div>
            </div>
        </section>
    )
}

const methodologyCss = `
@font-face{font-family:'DIAG Methodology Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Methodology Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.diag-methodology{box-sizing:border-box;position:relative;width:100%;padding:64px clamp(32px,8.333vw,160px) 112px;background:#171816;color:#EEECE6}
.diag-methodology *{box-sizing:border-box}
.diag-methodology h2,.diag-methodology p{margin:0;font-weight:400;text-align:left}
.diag-methodology__observation{max-width:700px;font-family:'DIAG Geist','DIAG Methodology Sans',Geist,Arial,sans-serif;font-size:23px;line-height:1.5;letter-spacing:-.3px;text-wrap:pretty}
.diag-methodology__finding{display:block;color:#A6A49D}
.diag-methodology__knowing{display:block;max-width:680px;margin-top:12px;color:#EEECE6}
.diag-methodology__method{margin-top:96px}
.diag-methodology__heading{max-width:670px;font-family:'DIAG Instrument','DIAG Methodology Serif','Instrument Serif',Georgia,serif;font-size:clamp(40px,3.7vw,56px);line-height:1.12;letter-spacing:-.022em}
.diag-methodology__heading>span{display:block}
.diag-methodology__body{margin-top:32px;padding-top:40px;border-top:1px solid #353631}
.diag-methodology .diag-methodology__explanation{max-width:540px;margin-left:auto;font-family:'DIAG Geist','DIAG Methodology Sans',Geist,Arial,sans-serif;font-size:21px;line-height:1.65;letter-spacing:-.2px;color:#A6A49D;text-wrap:pretty}
.diag-methodology [data-methodology-beat]{opacity:1;transform:translateY(0);transition:opacity .65s ease,transform .65s cubic-bezier(.22,1,.36,1)}
.diag-methodology [data-methodology-pending]{opacity:0;transform:translateY(6px)}
@media(min-width:768px) and (max-width:1100px){.diag-methodology{padding-top:56px;padding-bottom:96px}.diag-methodology__observation{font-size:21px;max-width:640px}.diag-methodology .diag-methodology__explanation{font-size:20px;max-width:520px}}
@media(max-width:767px){
 .diag-methodology{padding:48px 24px 80px}
 .diag-methodology__observation{font-size:18px;line-height:1.55;letter-spacing:-.1px}
 .diag-methodology__knowing{margin-top:12px}
 .diag-methodology__method{margin-top:56px}
 .diag-methodology__heading{font-size:clamp(32px,9.5vw,40px);line-height:1.13;letter-spacing:-.018em}
 .diag-methodology__body{margin-top:28px;padding-top:28px}
 .diag-methodology .diag-methodology__explanation{margin-left:0;max-width:100%;font-size:18px;line-height:1.65;letter-spacing:-.1px}
}
@media(max-width:359px){.diag-methodology{padding-right:20px;padding-left:20px}.diag-methodology__heading{font-size:32px}}
@media(prefers-reduced-motion:reduce){.diag-methodology [data-methodology-beat],.diag-methodology [data-methodology-pending]{opacity:1!important;transform:none!important;transition:none!important}}
`

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 800
export default function DIAGMethodology(props: MethodologyProps) {
    return (
        <MethodologySection
            {...props}
            animate={
                RenderTarget.current() !== RenderTarget.canvas &&
                props.animate !== false
            }
        />
    )
}
