import * as React from "react"

type Props = { style?: React.CSSProperties }

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 520
export default function DIAGWhatYouReceive({ style }: Props) {
    const headingId = React.useId()

    return (
        <section
            className="diag-deliverable"
            style={{ ...style, height: "auto" }}
            aria-labelledby={headingId}
        >
            <style dangerouslySetInnerHTML={{ __html: deliverableCss }} />
            <div className="diag-deliverable__content">
                <p className="diag-deliverable__label">WHAT YOU RECEIVE</p>
                <h2 id={headingId} className="diag-deliverable__heading">
                    Your entire landing page, rewritten.
                </h2>
                <p className="diag-deliverable__body">
                    Delivered in Notion, section by section, ready to paste into
                    your builder. Your original copy sits beside each rewrite,
                    so you can see exactly what changed and why.
                </p>
                <p className="diag-deliverable__revision">
                    One round of revisions included.
                </p>
            </div>
        </section>
    )
}

const deliverableCss = `
@font-face{font-family:'DIAG Deliverable Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
@font-face{font-family:'DIAG Deliverable Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.diag-deliverable{box-sizing:border-box;width:100%;padding:120px;background:#171816;color:#EEECE6;text-align:left}
.diag-deliverable__content{box-sizing:border-box;width:100%;max-width:720px}
.diag-deliverable .diag-deliverable__label{margin:0 0 24px;font:400 12px/1.4 'DIAG Geist','DIAG Deliverable Sans',Geist,Arial,sans-serif;letter-spacing:1.8px;color:#A68A5B}
.diag-deliverable .diag-deliverable__heading{margin:0;font:400 48px/1.12 'DIAG Instrument','DIAG Deliverable Serif','Instrument Serif',Georgia,serif;letter-spacing:-.96px;color:#EEECE6;text-wrap:pretty}
.diag-deliverable .diag-deliverable__body{margin:24px 0 0;font:400 20px/1.6 'DIAG Geist','DIAG Deliverable Sans',Geist,Arial,sans-serif;letter-spacing:-.2px;color:#A6A49D;text-wrap:pretty}
.diag-deliverable .diag-deliverable__revision{margin:36px 0 0;padding-top:24px;border-top:1px solid #353631;font:400 18px/1.5 'DIAG Geist','DIAG Deliverable Sans',Geist,Arial,sans-serif;letter-spacing:-.1px;color:#A6A49D}
@media(min-width:768px) and (max-width:1100px){.diag-deliverable{padding-right:64px;padding-left:64px}}
@media(max-width:767px){.diag-deliverable{padding:80px 24px}.diag-deliverable .diag-deliverable__heading{font-size:36px;line-height:1.15;letter-spacing:-.6px}.diag-deliverable .diag-deliverable__body{font-size:18px;line-height:1.6}.diag-deliverable .diag-deliverable__revision{margin-top:32px;font-size:16px}}
@media(max-width:359px){.diag-deliverable{padding-right:20px;padding-left:20px}}
`
