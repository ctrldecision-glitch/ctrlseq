import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

type Props = { style?: React.CSSProperties; intakeUrl?: string }

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 480
export default function DIAGPrice({ style, intakeUrl }: Props) {
    const headingId = React.useId()

    return (
        <section
            className="diag-price"
            style={{ ...style, height: "auto" }}
            aria-labelledby={headingId}
        >
            <style dangerouslySetInnerHTML={{ __html: priceCss }} />
            <div className="diag-price__content">
                <p className="diag-price__label">PRICE</p>
                <h2 id={headingId} className="diag-price__total">
                    $149 total.
                </h2>
                <p className="diag-price__terms">
                    <span>$74.50 to start.</span>
                    <span>$74.50 when I deliver.</span>
                </p>
                <p className="diag-price__delivery">
                    Delivered within 24 hours of receiving your deposit and
                    required materials.
                </p>
                <a className="diag-price__cta" href={intakeUrl}>
                    Get your page rewritten
                </a>
            </div>
        </section>
    )
}

const priceCss = `
@font-face{font-family:'DIAG Price Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Price Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.diag-price{box-sizing:border-box;width:100%;padding:120px;background:#171816;color:#EEECE6;text-align:left}
.diag-price__content{box-sizing:border-box;width:100%;max-width:720px}
.diag-price .diag-price__label{margin:0 0 24px;font:400 12px/1.4 'DIAG Geist','DIAG Price Sans',Geist,Arial,sans-serif;letter-spacing:1.8px;color:#A68A5B}
.diag-price .diag-price__total{margin:0;font:400 88px/1.05 'DIAG Instrument','DIAG Price Serif','Instrument Serif',Georgia,serif;letter-spacing:-1.76px;color:#EEECE6}
.diag-price .diag-price__terms{margin:28px 0 0;font:400 20px/1.6 'DIAG Geist','DIAG Price Sans',Geist,Arial,sans-serif;letter-spacing:-.2px;color:#A6A49D}
.diag-price__terms>span{display:block}
.diag-price__terms>span+span{margin-top:4px}
.diag-price .diag-price__delivery{margin:24px 0 0;font:400 18px/1.5 'DIAG Geist','DIAG Price Sans',Geist,Arial,sans-serif;letter-spacing:-.1px;color:#A6A49D}
.diag-price .diag-price__cta{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:40px;margin-top:32px;padding:0 16px;border:0;border-radius:999px;background:#EEECE6;color:#171816;text-decoration:none;font:500 14px/1 Inter,Arial,sans-serif;text-align:center;white-space:nowrap}
.diag-price .diag-price__cta:focus-visible{outline:2px solid #A68A5B;outline-offset:4px}
@media(min-width:768px) and (max-width:1100px){.diag-price{padding-right:64px;padding-left:64px}}
@media(max-width:767px){.diag-price{padding:80px 24px}.diag-price .diag-price__total{font-size:64px;letter-spacing:-1.28px}.diag-price .diag-price__terms{margin-top:24px;font-size:18px}.diag-price .diag-price__delivery{font-size:16px}}
@media(max-width:359px){.diag-price{padding-right:20px;padding-left:20px}.diag-price .diag-price__total{font-size:58px;letter-spacing:-1.16px}}
`

addPropertyControls(DIAGPrice, {
    intakeUrl: { type: ControlType.Link, title: "Intake page" },
})
