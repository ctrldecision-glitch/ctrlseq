import React from "react"
import Navbar from "./components/Navbar"
import Hero from "./components/Hero"
import Narrative from "./components/Narrative"
import Inspection from "./components/Inspection"
import Verdict from "./components/Verdict"
import DiagnosticOrbit from "./components/DiagnosticOrbit"
import Methodology from "./components/Methodology"
import Yourecieve from "./components/Yourecieve"
import BeforeAfter from "./components/BeforeAfter"
import Price from "./components/Price"
import Footer from "./components/Footer"

export default function App() {
    return (
        <>
            <Navbar />
            <main id="main">
                <Hero />
                <Narrative />
                <Inspection />
                <Verdict />
                <DiagnosticOrbit />
                <Methodology />
                <Yourecieve />
                <BeforeAfter
                    beforeDesktop="/images/before-desktop.svg"
                    beforeMobile="/images/before-mobile.png"
                    afterDesktop="/images/after-desktop.svg"
                    afterMobile="/images/after-mobile.svg"
                />
                <Price />
            </main>
            <Footer />
        </>
    )
}
