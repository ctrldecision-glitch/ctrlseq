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
                <Methodology />
                <DiagnosticOrbit />
                <BeforeAfter
                    beforeDesktop="/images/Desktop before-pricing.svg"
                    beforeMobile="/images/Mobile before-pricing.png"
                    afterDesktop="/images/Desktop after-pricing.svg"
                    afterMobile="/images/Mobile after-pricing.png"
                />
                <Yourecieve />
                <Price intakeUrl={import.meta.env.VITE_INTAKE_URL} />
            </main>
            <Footer emailUrl={import.meta.env.VITE_EMAIL_URL} />
        </>
    )
}
