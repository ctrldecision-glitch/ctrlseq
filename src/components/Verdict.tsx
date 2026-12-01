import * as React from "react"
import { RenderTarget } from "framer"

type VerdictProps = { style?: React.CSSProperties; animate?: boolean }

function VerdictSection({ style, animate = true }: VerdictProps) {
    const sectionRef = React.useRef<HTMLElement>(null)
    const headingId = React.useId()

    React.useEffect(() => {
        const section = sectionRef.current
        if (!section || !animate) return
        const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
        if (preference.matches || !("IntersectionObserver" in window)) return
        const beats = Array.from(
            section.querySelectorAll<HTMLElement>("[data-verdict-beat]")
        )
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue
                    entry.target.removeAttribute("data-verdict-pending")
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
                    beat.setAttribute("data-verdict-pending", "")
                    observer.observe(beat)
                }
            })
        }
        if (document.readyState === "complete") arm()
        else window.addEventListener("pageshow", arm, { once: true })
        const showAll = () => {
            observer.disconnect()
            for (const beat of beats)
                beat.removeAttribute("data-verdict-pending")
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
            className="diag-verdict"
            style={{ ...style, height: "auto" }}
            aria-labelledby={headingId}
        >
            <style dangerouslySetInnerHTML={{ __html: verdictCss }} />
            <div className="diag-verdict__answer">
                <p className="diag-verdict__explanation" data-verdict-beat>
                    If not, when they finally see your $1,000–$3,000 price, they
                    know exactly what you're charging.
                </p>
                <p className="diag-verdict__realization" data-verdict-beat>
                    But not what waiting is costing them.
                </p>
            </div>
            <h2
                id={headingId}
                className="diag-verdict__statement"
                data-verdict-beat
            >
                <span>Your price feels expensive. </span>
                <span>
                    Doing nothing feels <em>free.</em>
                </span>
            </h2>
            <div className="diag-verdict__alternative" data-verdict-beat>
                <p>
                    If there is, the leak may be elsewhere: in your proof,
                    differentiation, or how you frame the price.
                </p>
            </div>
        </section>
    )
}

const verdictCss = `
@font-face{font-family:'DIAG Verdict Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Verdict Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zATjnTNgNq55w.woff2') format('woff2');font-style:italic;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Verdict Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.diag-verdict{box-sizing:border-box;position:relative;width:100%;margin-top:-32px;padding:0 clamp(32px,8.333vw,160px) 112px;background:#171816;color:#EEECE6}
.diag-verdict *{box-sizing:border-box}
.diag-verdict h2,.diag-verdict p{margin:0;font-weight:400;text-align:left}
.diag-verdict__answer{margin-left:calc(38% + clamp(48px,6.85vw,96px) * .62 + 33px);max-width:620px}
.diag-verdict__explanation,.diag-verdict__alternative p{font-family:'DIAG Geist','DIAG Verdict Sans',Geist,Arial,sans-serif;color:#A6A49D;font-size:18px;line-height:1.65;letter-spacing:-.1px;text-wrap:pretty}
.diag-verdict .diag-verdict__realization{max-width:490px;margin-top:24px;font-family:'DIAG Instrument','DIAG Verdict Serif','Instrument Serif',Georgia,serif;font-size:clamp(32px,2.72vw,40px);line-height:1.2;letter-spacing:-.017em;text-wrap:pretty}
.diag-verdict .diag-verdict__statement{max-width:1000px;margin-top:120px;font-family:'DIAG Instrument','DIAG Verdict Serif','Instrument Serif',Georgia,serif;font-size:clamp(54px,5.4vw,84px);line-height:1.055;letter-spacing:-.026em}
.diag-verdict__statement>span{display:block}
.diag-verdict__statement em{font-weight:400;font-style:italic;color:#A68A5B}
.diag-verdict__alternative{margin-top:72px;padding-top:28px;border-top:1px solid #353631}
.diag-verdict__alternative p{max-width:700px}
.diag-verdict [data-verdict-beat]{opacity:1;transform:translateY(0);transition:opacity .65s ease,transform .65s cubic-bezier(.22,1,.36,1)}
.diag-verdict [data-verdict-pending]{opacity:0;transform:translateY(6px)}
@media(min-width:768px) and (max-width:1100px){.diag-verdict{margin-top:-24px;padding-bottom:96px}.diag-verdict__answer{margin-left:calc(38% + 49.8px)}.diag-verdict .diag-verdict__statement{margin-top:96px}.diag-verdict__alternative{margin-top:56px}}
@media(max-width:767px){
 .diag-verdict{margin-top:0;padding:0 24px 80px}
 .diag-verdict__answer{margin-left:0;max-width:100%}
 .diag-verdict__explanation,.diag-verdict__alternative p{font-size:17px;line-height:1.6}
 .diag-verdict .diag-verdict__realization{margin-top:20px;font-size:30px;line-height:1.2;max-width:360px}
 .diag-verdict .diag-verdict__statement{margin-top:72px;font-size:clamp(32px,10vw,46px);line-height:1.1;letter-spacing:-.023em}
 .diag-verdict__alternative{margin-top:44px;padding-top:24px}
}
@media(max-width:359px){.diag-verdict{padding-right:20px;padding-left:20px}.diag-verdict .diag-verdict__realization{font-size:28px}}
@media(prefers-reduced-motion:reduce){.diag-verdict [data-verdict-beat],.diag-verdict [data-verdict-pending]{opacity:1!important;transform:none!important;transition:none!important}}
`

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 800
export default function DIAGVerdict(props: VerdictProps) {
    return (
        <VerdictSection
            {...props}
            animate={
                RenderTarget.current() !== RenderTarget.canvas &&
                props.animate !== false
            }
        />
    )
}
