import * as React from "react"
import { RenderTarget } from "framer"
import {
    animate,
    motion,
    useMotionValue,
    useReducedMotion,
    useSpring,
} from "framer-motion"

type OrbitProps = { style?: React.CSSProperties; isCanvas?: boolean }

const diagnoses = [
    {
        problem: "The problem section lists\n“most people’s” problems.",
        rebuild:
            "I replace generic problems with the problem your buyer already recognizes.",
        lead: "The one that makes them think:",
        thought: "This is my exact situation.",
    },
    {
        problem: "Nothing says what\nanother month costs.",
        rebuild:
            "I make the cost of waiting concrete for your buyer: what staying in the same situation is costing them now, and what another month of waiting could cost.",
        lead: "So they think:",
        thought:
            "This problem is already costing me. If I keep waiting, it gets worse.",
    },
    {
        problem: "The result has no clear\nnumber or timeframe.",
        rebuild:
            "I identify the most important outcome your offer can credibly promise and make it the central message. Every other section supports it.",
    },
    {
        problem: "They can’t see how it works\nbefore applying.",
        rebuild:
            "I lay out the mechanism step by step before the CTA, so buyers can see how the offer delivers the promised result.",
    },
    {
        problem: "The proof isn’t someone like them.",
        rebuild:
            "I move your closest match first, showing where they started and what changed. If you don’t have one yet, I tell you exactly what to collect.",
    },
    {
        problem: "The price isn’t weighed\nagainst the result.",
        rebuild:
            "I put the price beside what one result is worth to your buyer, so they compare what they stand to gain against what waiting is already costing them.",
    },
]

function DecisionSequenceOrbit({ style, isCanvas = false }: OrbitProps) {
    const sectionRef = React.useRef<HTMLElement>(null)
    const trackRef = React.useRef<HTMLDivElement>(null)
    const stageRef = React.useRef<HTMLDivElement>(null)
    const geometryFrameRef = React.useRef<HTMLDivElement>(null)
    const viewportProbeRef = React.useRef<HTMLDivElement>(null)
    const panelRef = React.useRef<HTMLDivElement>(null)
    const contentRef = React.useRef<HTMLDivElement>(null)
    const headingTextRef = React.useRef<HTMLSpanElement>(null)
    const upperContinuationRef = React.useRef<SVGPathElement>(null)
    const lowerContinuationRef = React.useRef<SVGPathElement>(null)
    const headingId = React.useId()
    const [viewport, setViewport] = React.useState({ width: 1440, height: 900 })
    const [measuredStageHeight, setMeasuredStageHeight] = React.useState(0)
    const [active, setActive] = React.useState(0)
    const [shown, setShown] = React.useState(0)
    const [fading, setFading] = React.useState(false)
    const [scrollReady, setScrollReady] = React.useState(false)
    const reduced = useReducedMotion() ?? false
    const activeRef = React.useRef(0)
    const shownRef = React.useRef(0)
    const reducedRef = React.useRef(false)
    const restoringScroll = React.useRef(true)
    const geometryRef = React.useRef({
        x: 0,
        y: 450,
        width: 1440,
        height: 900,
        radius: 648,
    })
    const mobileDotClipRef = React.useRef({ top: 0, bottom: Infinity })
    const progressTarget = useMotionValue(0)
    const copyY = useMotionValue(0)
    const copyOpacity = useMotionValue(1)
    const dotX = useMotionValue(0)
    const dotY = useMotionValue(0)
    const dotVisibility = useMotionValue<"visible" | "hidden">("hidden")
    // Original spring response, with subpixel settling precision for a 0–1 value.
    const springProgress = useSpring(progressTarget, {
        stiffness: 460,
        damping: 36,
        mass: 0.35,
        restDelta: 0.000001,
        restSpeed: 0.00001,
    })
    const steps = diagnoses.length - 1
    const mobile = viewport.width <= 900
    // On unusually tall desktop frames, retain enough circumference for a dot
    // to leave the frame before the next 60-degree position reaches the center.
    const orbitSize = mobile
        ? viewport.width < 768
            ? Math.min(Math.max(viewport.height, isCanvas ? 900 : 620), 1320)
            : Math.min(viewport.height, 1320)
        : Math.max(
              Math.min(viewport.width * 0.9, 1320),
              (Math.max(viewport.height, measuredStageHeight) + 12) /
                  Math.sin(Math.PI / 3)
          )
    const stepAngle = 60

    const paintDot = React.useCallback(
        (value: number) => {
            const frame = geometryRef.current
            const angle =
                ((shownRef.current - value * steps) * stepAngle * Math.PI) / 180
            const pixelRatio =
                typeof window === "undefined" ? 1 : window.devicePixelRatio || 1
            const pathX = frame.x + Math.cos(angle) * frame.radius
            const pathY = frame.y + Math.sin(angle) * frame.radius
            // Mobile paints a vector circle, so retain continuous coordinates.
            // Desktop keeps its existing pixel-snapped compositor placement.
            const x = mobile
                ? pathX
                : Math.round(pathX * pixelRatio) / pixelRatio
            const y = mobile
                ? pathY
                : Math.round(pathY * pixelRatio) / pixelRatio
            dotX.set(x)
            dotY.set(y)
            const topEdge = mobile
                ? Math.max(0, mobileDotClipRef.current.top) + 6
                : 4
            const bottomEdge = mobile
                ? Math.min(frame.height, mobileDotClipRef.current.bottom) - 6
                : frame.height - 4
            const sideInset = mobile ? 6 : 4
            dotVisibility.set(
                x >= sideInset &&
                    x <= frame.width - sideInset &&
                    y >= topEdge &&
                    y <= bottomEdge
                    ? "visible"
                    : "hidden"
            )
        },
        [dotX, dotY, dotVisibility, steps, mobile, stepAngle]
    )

    React.useLayoutEffect(() => {
        const section = sectionRef.current
        if (!section) return
        const restores: (() => void)[] = []
        let child: HTMLElement = section
        // Framer can clip an otherwise overflow-visible code component in its
        // enclosing Frame. Open only wrappers containing this orbit alone.
        // Stop at the shared page stack; its other sections are untouched.
        for (let depth = 0; depth < 4; depth++) {
            const parent = child.parentElement
            if (
                !parent ||
                parent.children.length !== 1 ||
                parent.firstElementChild !== child
            )
                break
            const computed = getComputedStyle(parent)
            if (
                [computed.overflowX, computed.overflowY].some(
                    (value) => value === "clip" || value === "hidden"
                )
            ) {
                const properties = ["overflow", "overflow-x", "overflow-y"]
                const previous = properties.map((name) => ({
                    name,
                    value: parent.style.getPropertyValue(name),
                    priority: parent.style.getPropertyPriority(name),
                }))
                parent.style.setProperty("overflow", "visible", "important")
                restores.push(() => {
                    if (
                        parent.style.getPropertyValue("overflow") !==
                            "visible" ||
                        parent.style.getPropertyPriority("overflow") !==
                            "important"
                    )
                        return
                    properties.forEach((name) =>
                        parent.style.removeProperty(name)
                    )
                    previous.forEach(({ name, value, priority }) => {
                        if (value)
                            parent.style.setProperty(name, value, priority)
                    })
                })
            }
            child = parent
        }
        return () => restores.forEach((restore) => restore())
    }, [mobile])

    const dotIsVisible = React.useCallback(
        (index: number, value: number) => {
            const frame = geometryRef.current
            const angle = ((index - value * steps) * stepAngle * Math.PI) / 180
            const x = frame.x + Math.cos(angle) * frame.radius
            const y = frame.y + Math.sin(angle) * frame.radius
            // Include the entire 8px dot and a 1px antialiasing margin.
            return (
                x + 5 >= 0 &&
                x - 5 <= frame.width &&
                y + 5 >= 0 &&
                y - 5 <= frame.height
            )
        },
        [steps, stepAngle]
    )

    const syncActive = React.useCallback(
        (value: number) => {
            const position = value * steps
            const current = shownRef.current
            let next = current
            const direction = position > current ? 1 : -1
            while (
                next >= 0 &&
                next <= steps &&
                direction * (position - next) > 0 &&
                !dotIsVisible(next, value)
            ) {
                const candidate = next + direction
                if (candidate < 0 || candidate > steps) break
                next = candidate
            }
            if (next !== activeRef.current) {
                activeRef.current = next
                setActive(next)
            }
        },
        [steps, dotIsVisible]
    )

    React.useEffect(() => {
        reducedRef.current = reduced
        if (reduced) springProgress.jump(progressTarget.get())
    }, [reduced, springProgress, progressTarget])

    React.useEffect(
        () =>
            springProgress.on("change", (value) => {
                // Paint one independent dot directly from the original spring.
                // No per-frame React renders or number-button transforms.
                paintDot(value)
                syncActive(value)
            }),
        [springProgress, syncActive, paintDot]
    )

    React.useLayoutEffect(() => {
        const update = () =>
            setViewport({
                width: window.innerWidth,
                height:
                    viewportProbeRef.current?.clientHeight ||
                    window.innerHeight,
            })
        update()
        window.addEventListener("resize", update, { passive: true })
        return () => window.removeEventListener("resize", update)
    }, [])

    React.useLayoutEffect(() => {
        const section = sectionRef.current
        const panel = panelRef.current
        if (!section || !panel) return
        const measure = () => {
            const content = contentRef.current
            const stage = stageRef.current
            const panelHeight = panel.getBoundingClientRect().height
            section.style.setProperty(
                "--orbit-panel-height",
                panelHeight + "px"
            )
            // All six copy panels share one grid cell. Its natural height is
            // the tallest diagnosis. Include the mobile ring and number row.
            const chromeHeight = mobile ? 160 : 136
            const minimum = Math.ceil(panelHeight + chromeHeight)
            setMeasuredStageHeight(minimum)
            if (!mobile && content && stage) {
                const gridInset = Math.min(
                    160,
                    Math.max(32, viewport.width * 0.08333)
                )
                const precedingColumnWidth = viewport.width <= 1100 ? 520 : 540
                const columnStart = Math.max(
                    gridInset,
                    stage.getBoundingClientRect().width -
                        gridInset -
                        precedingColumnWidth
                )
                const numeral = section.querySelector<HTMLElement>(
                    ".diag-orbit__node.is-displayed > span"
                )
                section.style.setProperty(
                    "--orbit-diagnosis-x",
                    Math.min(columnStart, orbitSize * 0.325 + 96) + "px"
                )
                section.style.setProperty(
                    "--orbit-heading-column-x",
                    columnStart + "px"
                )
                section.style.setProperty(
                    "--orbit-numeral-width",
                    (numeral?.getBoundingClientRect().width || 44) + "px"
                )
            }
            section.style.setProperty("--orbit-stage-min", minimum + "px")
            const stageHeight = Math.max(viewport.height, minimum)
            section.style.setProperty(
                "--orbit-sticky-top",
                Math.min(0, viewport.height - stageHeight) + "px"
            )
            if (mobile) {
                const frame = stage?.getBoundingClientRect()
                if (frame) {
                    const centerX =
                        viewport.width < 768
                            ? -viewport.width * 0.42 +
                              (Math.round(viewport.width * 1.23) - orbitSize) /
                                  2
                            : -frame.width * 0.05
                    const radius = orbitSize / 2 - 0.5
                    const halfChord = Math.sqrt(
                        Math.max(0, radius ** 2 - centerX ** 2)
                    )
                    const navbarBottom =
                        document
                            .querySelector<HTMLElement>(".diag-navbar")
                            ?.getBoundingClientRect().bottom || 0
                    // Put the left-edge intersection directly on the divider.
                    const dividerY =
                        navbarBottom || (viewport.width <= 760 ? 68 : 78)
                    const centerY = Math.min(
                        frame.height / 2,
                        halfChord + dividerY - 1
                    )
                    mobileDotClipRef.current = {
                        top: navbarBottom - frame.top,
                        bottom: window.innerHeight - frame.top,
                    }
                    section.style.setProperty(
                        "--orbit-center-x",
                        centerX + "px"
                    )
                    section.style.setProperty(
                        "--orbit-mobile-center-y",
                        centerY + "px"
                    )
                    geometryRef.current = {
                        x: centerX,
                        y: centerY,
                        width: frame.width,
                        height: frame.height,
                        radius,
                    }
                    // Collapse only the unused tail after the released stage.
                    // Track length and spring progress remain unchanged. Keep
                    // both the circular exit and the final diagnosis clear.
                    const lastPanel = panel.querySelector<HTMLElement>(
                        ".diag-orbit__panel:last-child"
                    )
                    const lastCopyBottom =
                        frame.height / 2 -
                        panelHeight / 2 +
                        (lastPanel?.offsetHeight || panelHeight)
                    const exitY = Math.max(centerY + halfChord, lastCopyBottom)
                    const nextPadding = viewport.width < 768 ? 80 : 120
                    const trim = Math.max(
                        0,
                        frame.height + nextPadding - exitY - 64
                    )
                    section.style.setProperty(
                        "--orbit-mobile-tail-trim",
                        trim + "px"
                    )
                    paintDot(springProgress.get())
                }
                return
            }
            if (content && stage) {
                const halfFrame = stage.getBoundingClientRect().height / 2
                const radius = orbitSize / 2
                const diagnosisX = parseFloat(
                    section.style.getPropertyValue("--orbit-diagnosis-x")
                )
                // The diagnosis begins 96px beyond the unchanged ring edge.
                const originalDiagnosisX = parseFloat(
                    section.style.getPropertyValue("--orbit-heading-column-x")
                )
                const centerX = Math.min(
                    originalDiagnosisX - 96 - radius,
                    -radius * 0.35
                )
                geometryRef.current = {
                    x: centerX,
                    y: halfFrame,
                    width: stage.getBoundingClientRect().width,
                    height: stage.getBoundingClientRect().height,
                    radius,
                }
                paintDot(springProgress.get())
                section.style.setProperty("--orbit-center-x", centerX + "px")
                section.style.setProperty("--orbit-center-y", halfFrame + "px")
                // Both continuations use the main ring's stroke centerline.
                const strokeRadius = radius - 0.5
                let upperPath = ""
                let lowerPath = ""
                let exitDepth = 0
                if (strokeRadius > halfFrame) {
                    const halfChord = Math.sqrt(
                        strokeRadius ** 2 - halfFrame ** 2
                    )
                    const right = centerX + halfChord
                    const left = Math.max(0, centerX - halfChord)
                    if (right > left) {
                        const depth =
                            left === 0
                                ? Math.max(
                                      0,
                                      Math.sqrt(
                                          strokeRadius ** 2 - centerX ** 2
                                      ) - halfFrame
                                  )
                                : 0
                        exitDepth = depth
                        const arc = `A ${strokeRadius} ${strokeRadius} 0 0 1`
                        upperPath = `M ${left} ${-depth} ${arc} ${right} 0`
                        lowerPath = `M ${right} 0 ${arc} ${left} ${depth}`
                    }
                }
                upperContinuationRef.current?.setAttribute("d", upperPath)
                lowerContinuationRef.current?.setAttribute("d", lowerPath)
                // Reserve room after the scroll track, so the following case
                // study label clears the circle's exit by 96px. Its existing
                // 120px top padding contributes to that gap.
                section.style.setProperty(
                    "--orbit-exit-space",
                    Math.max(48, exitDepth - 24) + "px"
                )
                const trackOffset = trackRef.current
                    ? trackRef.current.getBoundingClientRect().top -
                      section.getBoundingClientRect().top
                    : 0
                section.style.setProperty(
                    "--orbit-stage-offset",
                    trackOffset + "px"
                )
                section.style.setProperty(
                    "--orbit-heading-width",
                    Math.max(
                        88,
                        originalDiagnosisX -
                            96 -
                            Math.min(
                                160,
                                Math.max(32, viewport.width * 0.08333)
                            ) -
                            24
                    ) + "px"
                )
                const headingText = headingTextRef.current
                if (!mobile && headingText) {
                    const range = document.createRange()
                    range.selectNodeContents(headingText)
                    const right =
                        range.getBoundingClientRect().right -
                        stage.getBoundingClientRect().left +
                        24
                    const upperEdge =
                        halfFrame -
                        Math.sqrt(
                            Math.max(
                                0,
                                strokeRadius * strokeRadius -
                                    (right - centerX) ** 2
                            )
                        )
                    // Fit the existing heading inside the completed circle;
                    // its original flow slot preserves every content position.
                    const heading = headingText.parentElement!
                    section.style.setProperty(
                        "--orbit-heading-drop",
                        trackOffset + upperEdge + 24 - heading.offsetTop + "px"
                    )
                }
                section.style.setProperty(
                    "--orbit-content-y",
                    content.getBoundingClientRect().top -
                        stage.getBoundingClientRect().top +
                        "px"
                )
            }
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(panel)
        if (mobile && geometryFrameRef.current)
            observer.observe(geometryFrameRef.current)
        if (headingTextRef.current) observer.observe(headingTextRef.current)
        section
            .querySelectorAll<HTMLElement>(".diag-orbit__node > span")
            .forEach((numeral) => observer.observe(numeral))
        return () => observer.disconnect()
    }, [
        mobile,
        viewport.height,
        viewport.width,
        shown,
        orbitSize,
        paintDot,
        springProgress,
    ])

    React.useLayoutEffect(() => {
        if (isCanvas) return
        let frame = 0
        const readProgress = () => {
            const track = trackRef.current
            const stage = stageRef.current
            if (!track || !stage) return
            const rect = track.getBoundingClientRect()
            if (mobile) {
                const stageRect = stage.getBoundingClientRect()
                const navbarBottom =
                    document
                        .querySelector<HTMLElement>(".diag-navbar")
                        ?.getBoundingClientRect().bottom || 0
                mobileDotClipRef.current = {
                    top: navbarBottom - stageRect.top,
                    bottom: window.innerHeight - stageRect.top,
                }
                paintDot(springProgress.get())
            }
            const distance = Math.max(
                1,
                rect.height - stage.getBoundingClientRect().height
            )
            const raw = Math.max(0, Math.min(1, -rect.top / distance))
            // Keep the original lead-in and end holds.
            const next = Math.max(0, Math.min(1, (raw - 0.06) / 0.88))
            if (restoringScroll.current) {
                // Read the restored position as the starting state, so
                // reload never plays through diagnoses from step 01.
                progressTarget.jump(next)
                springProgress.jump(next)
                syncActive(next)
                shownRef.current = activeRef.current
                setShown(activeRef.current)
                paintDot(next)
                return
            }
            progressTarget.set(next)
            if (reducedRef.current) {
                springProgress.jump(next)
                paintDot(next)
                syncActive(next)
            }
        }
        const update = () => {
            if (frame) return
            frame = requestAnimationFrame(() => {
                frame = 0
                readProgress()
            })
        }
        let cancelled = false
        const finishRestoration = () => {
            Promise.all([
                document.fonts.load('400 30px "DIAG Instrument"'),
                document.fonts.load('400 17px "DIAG Geist"'),
            ])
                .catch(() => {})
                .then(() => {
                    if (cancelled) return
                    cancelAnimationFrame(frame)
                    frame = requestAnimationFrame(() => {
                        frame = 0
                        readProgress()
                        restoringScroll.current = false
                        setScrollReady(true)
                    })
                })
        }
        if (restoringScroll.current) {
            if (
                viewport.width === window.innerWidth &&
                viewport.height ===
                    (viewportProbeRef.current?.clientHeight ||
                        window.innerHeight)
            )
                readProgress()
            if (document.readyState === "complete") finishRestoration()
            else
                window.addEventListener("pageshow", finishRestoration, {
                    once: true,
                })
        } else update()
        window.addEventListener("scroll", update, { passive: true })
        window.addEventListener("resize", update, { passive: true })
        document.addEventListener("scroll", update, true)
        const observer = new ResizeObserver(update)
        if (trackRef.current) observer.observe(trackRef.current)
        if (stageRef.current) observer.observe(stageRef.current)
        return () => {
            cancelAnimationFrame(frame)
            observer.disconnect()
            cancelled = true
            window.removeEventListener("pageshow", finishRestoration)
            window.removeEventListener("scroll", update)
            window.removeEventListener("resize", update)
            document.removeEventListener("scroll", update, true)
        }
    }, [
        isCanvas,
        syncActive,
        progressTarget,
        springProgress,
        paintDot,
        viewport.width,
        viewport.height,
    ])

    React.useEffect(() => {
        if (reduced || isCanvas) {
            shownRef.current = active
            paintDot(springProgress.get())
            setShown(active)
            setFading(false)
            copyY.set(0)
            copyOpacity.set(1)
            return
        }
        let cancelled = false
        let enterFrame = 0
        const controls: { stop: () => void }[] = []
        const enter = () => {
            if (cancelled) return
            setFading(false)
            controls.push(
                animate(copyY, 0, { duration: 0.23, ease: [0.22, 1, 0.36, 1] }),
                animate(copyOpacity, 1, { duration: 0.23, ease: "easeOut" })
            )
        }
        const commit = () => {
            if (cancelled || active !== activeRef.current) return
            // A quick reversal can bring the old dot back into view while
            // fading. Never commit new copy until that dot is clipped again.
            if (dotIsVisible(shownRef.current, springProgress.get())) {
                activeRef.current = shownRef.current
                setActive(shownRef.current)
                enter()
                return
            }
            // Re-anchor the incoming ring label only after the outgoing
            // number and diagnosis are fully invisible, not after a timer.
            copyOpacity.set(0)
            copyY.set(-4)
            shownRef.current = active
            paintDot(springProgress.get())
            setShown(active)
            enterFrame = requestAnimationFrame(() => {
                enterFrame = requestAnimationFrame(enter)
            })
        }
        if (active === shownRef.current) {
            enter()
        } else {
            setFading(true)
            if (copyOpacity.get() <= 0.001) {
                commit()
            } else {
                controls.push(
                    animate(copyY, -4, {
                        duration: 0.15,
                        ease: [0.22, 1, 0.36, 1],
                    }),
                    animate(copyOpacity, 0, {
                        duration: 0.15,
                        ease: "easeOut",
                        onComplete: commit,
                    })
                )
            }
        }
        return () => {
            cancelled = true
            cancelAnimationFrame(enterFrame)
            controls.forEach((control) => control.stop())
        }
    }, [
        active,
        reduced,
        isCanvas,
        mobile,
        dotIsVisible,
        springProgress,
        copyY,
        copyOpacity,
        paintDot,
    ])

    const select = (index: number) => {
        const next = (index + diagnoses.length) % diagnoses.length
        if (isCanvas) {
            progressTarget.set(next / steps)
            springProgress.jump(next / steps)
            syncActive(next / steps)
            return
        }
        const track = trackRef.current
        const stage = stageRef.current
        if (!track || !stage) return
        const rect = track.getBoundingClientRect()
        const distance = Math.max(
            0,
            rect.height - stage.getBoundingClientRect().height
        )
        const raw = 0.06 + 0.88 * (next / steps)
        window.scrollTo({
            top: window.scrollY + rect.top + distance * raw,
            behavior: reduced ? "auto" : "smooth",
        })
    }

    const keyboardSelect = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
        event.preventDefault()
        select(activeRef.current + (event.key === "ArrowRight" ? 1 : -1))
    }

    return (
        <section
            ref={sectionRef}
            className={"diag-orbit" + (isCanvas ? " is-canvas" : "")}
            style={
                {
                    ...style,
                    height: "auto",
                    overflow: "visible",
                    "--orbit-size": orbitSize + "px",
                } as React.CSSProperties
            }
            aria-labelledby={headingId}
            data-orbit-ready={scrollReady || isCanvas ? "" : undefined}
        >
            <style dangerouslySetInnerHTML={{ __html: orbitCss }} />
            <div
                ref={viewportProbeRef}
                className="diag-orbit__viewport"
                aria-hidden="true"
            />
            <h2 id={headingId} className="diag-orbit__heading">
                <span ref={headingTextRef}>
                    What I'll diagnose and rebuild:
                </span>
            </h2>
            <svg
                className="diag-orbit__continuation diag-orbit__continuation--upper"
                aria-hidden="true"
            >
                <path ref={upperContinuationRef} />
            </svg>
            <svg
                className="diag-orbit__continuation diag-orbit__continuation--lower"
                aria-hidden="true"
            >
                <path ref={lowerContinuationRef} />
            </svg>
            <div ref={trackRef} className="diag-orbit__track">
                <div ref={stageRef} className="diag-orbit__sticky">
                    <div
                        ref={geometryFrameRef}
                        className="diag-orbit__geometry"
                    >
                        <div
                            className="diag-orbit__arc-field"
                            aria-hidden="true"
                        >
                            <div className="diag-orbit__ring" />
                        </div>
                        {mobile ? (
                            <svg
                                className="diag-orbit__mobile-dot"
                                aria-hidden="true"
                            >
                                <motion.circle
                                    cx={dotX}
                                    cy={dotY}
                                    r={4}
                                    fill="var(--accent)"
                                    initial={false}
                                    style={{ visibility: dotVisibility }}
                                />
                            </svg>
                        ) : (
                            <motion.div
                                className="diag-orbit__dot"
                                aria-hidden="true"
                                initial={false}
                                style={{
                                    x: dotX,
                                    y: dotY,
                                    visibility: dotVisibility,
                                }}
                            />
                        )}
                        <nav
                            className="diag-orbit__nodes"
                            aria-label="Choose a diagnosis"
                        >
                            {diagnoses.map((_, i) => {
                                const angle =
                                    ((i - springProgress.get() * steps) *
                                        stepAngle *
                                        Math.PI) /
                                    180
                                const x = (Math.cos(angle) * orbitSize) / 2
                                const y = (Math.sin(angle) * orbitSize) / 2
                                // Only the current gold label is visible. Keyboard
                                // navigation retains the same six-step sequence.
                                return (
                                    <button
                                        key={i}
                                        type="button"
                                        className={
                                            "diag-orbit__node" +
                                            (i === shown ? " is-active" : "") +
                                            (i === shown
                                                ? " is-displayed"
                                                : "") +
                                            (fading &&
                                            (i === active || i === shown)
                                                ? " is-label-hidden"
                                                : "")
                                        }
                                        style={
                                            {
                                                "--orbit-x": x + "px",
                                                "--orbit-y": y + "px",
                                                "--number-offset-x":
                                                    Math.cos(angle) * 38 + "px",
                                                "--number-offset-y":
                                                    Math.sin(angle) * 38 + "px",
                                            } as React.CSSProperties
                                        }
                                        aria-label={
                                            "Show diagnosis " +
                                            String(i + 1).padStart(2, "0")
                                        }
                                        aria-current={
                                            i === active ? "step" : undefined
                                        }
                                        tabIndex={i !== shown ? -1 : 0}
                                        onClick={() => select(i)}
                                        onKeyDown={keyboardSelect}
                                    >
                                        <motion.span
                                            initial={false}
                                            style={{
                                                opacity:
                                                    i === shown
                                                        ? copyOpacity
                                                        : undefined,
                                            }}
                                        >
                                            <span className="diag-orbit__digits">
                                                {String(i + 1).padStart(2, "0")}
                                            </span>
                                        </motion.span>
                                    </button>
                                )
                            })}
                        </nav>
                    </div>
                    <nav
                        className="diag-orbit__mobile-nav"
                        aria-label="Choose a diagnosis"
                    >
                        {diagnoses.map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                className={i === active ? "is-active" : ""}
                                aria-label={
                                    "Show diagnosis " +
                                    String(i + 1).padStart(2, "0")
                                }
                                aria-current={i === active ? "step" : undefined}
                                onClick={() => select(i)}
                                onKeyDown={keyboardSelect}
                            >
                                {String(i + 1).padStart(2, "0")}
                            </button>
                        ))}
                    </nav>
                    <div ref={contentRef} className="diag-orbit__content">
                        <motion.div
                            initial={false}
                            ref={panelRef}
                            className={
                                "diag-orbit__panels" +
                                (fading ? " is-fading" : "")
                            }
                            style={{ y: copyY, opacity: copyOpacity }}
                            aria-live="polite"
                            aria-atomic="true"
                            data-active-diagnosis={shown + 1}
                        >
                            {diagnoses.map((copy, i) => (
                                <article
                                    key={i}
                                    className={
                                        "diag-orbit__panel" +
                                        (i === shown ? " is-shown" : "")
                                    }
                                    aria-hidden={i !== shown}
                                >
                                    <h3 className="diag-orbit__problem">
                                        {i === 0 ? (
                                            <>
                                                <span className="diag-orbit__problem-desktop">
                                                    {copy.problem}
                                                </span>
                                                <span className="diag-orbit__problem-mobile">
                                                    <span>
                                                        The problem section
                                                    </span>
                                                    <span>
                                                        lists “most people’s”
                                                    </span>
                                                    <span>problems.</span>
                                                </span>
                                            </>
                                        ) : (
                                            copy.problem
                                        )}
                                    </h3>
                                    <p className="diag-orbit__rebuild">
                                        {copy.rebuild}
                                    </p>
                                    {"lead" in copy && (
                                        <p className="diag-orbit__lead">
                                            {copy.lead}
                                        </p>
                                    )}
                                    {"thought" in copy && (
                                        <p className="diag-orbit__thought">
                                            {copy.thought}
                                        </p>
                                    )}
                                </article>
                            ))}
                        </motion.div>
                    </div>
                </div>
            </div>
        </section>
    )
}

const orbitCss = `
.diag-orbit__problem-mobile{display:none}
@media(max-width:767px){.diag-orbit__problem-desktop{display:none}.diag-orbit__problem-mobile{display:block}.diag-orbit__problem-mobile>span{display:block;white-space:nowrap;text-wrap:initial}}
@font-face{font-family:'DIAG Orbit Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-2zcZj1bIkNo.woff2') format('woff2');font-weight:400;font-style:normal;font-display:swap}
@font-face{font-family:'DIAG Orbit Serif';src:url('https://fonts.gstatic.com/s/instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zATjnTNgNq55w.woff2') format('woff2');font-weight:400;font-style:italic;font-display:swap}
@font-face{font-family:'DIAG Orbit Sans';src:url('https://fonts.gstatic.com/s/geist/v5/gyBhhwUxId8gMGYQMKR3pzfaWI_RnOM4mJPby1QNtA.woff2') format('woff2');font-weight:400;font-style:normal;font-display:swap}
.diag-orbit{--paper:#171816;--ink:#EEECE6;--muted:#A6A49D;--line:#353631;--accent:#A68A5B;position:relative;box-sizing:border-box;width:100%;padding-top:64px;background:var(--paper);color:var(--ink);font-family:'DIAG Geist','DIAG Orbit Sans',Geist,Arial,sans-serif}
.diag-orbit *{box-sizing:border-box}
.diag-orbit__viewport{position:absolute;width:0;height:100svh;visibility:hidden;pointer-events:none}
.diag-orbit h2,.diag-orbit h3,.diag-orbit p{margin:0;font-weight:400;text-align:left}
.diag-orbit .diag-orbit__heading{padding:0 clamp(32px,8.333vw,160px);font-family:'DIAG Instrument','DIAG Orbit Serif','Instrument Serif',Georgia,serif;font-size:clamp(34px,3vw,44px);line-height:1.16;letter-spacing:-.02em}
.diag-orbit__continuation{display:none;position:absolute;left:0;width:100%;height:1px;overflow:visible;pointer-events:none}
.diag-orbit__continuation path{fill:none;stroke:var(--line);stroke-width:1;opacity:.55}
@media(min-width:901px){.diag-orbit{padding-bottom:var(--orbit-exit-space,clamp(48px,calc(min(42.1537vw,618.255px) - 50svh - 24.5px),360px))}.diag-orbit__continuation{display:block;z-index:1}.diag-orbit__continuation--upper{top:var(--orbit-stage-offset,160px)}.diag-orbit__continuation--lower{bottom:calc(var(--orbit-exit-space,clamp(48px,calc(min(42.1537vw,618.255px) - 50svh - 24.5px),360px)) - 1px)}.diag-orbit .diag-orbit__heading{position:relative;height:1.16em}.diag-orbit__heading>span{position:absolute;top:0;left:clamp(32px,8.333vw,160px);width:var(--orbit-heading-width,460px)}}
.diag-orbit__track{position:relative;height:calc(100svh + 5200px);margin-top:48px}
@media(min-width:901px){.diag-orbit__track{margin-top:288px}}
.diag-orbit__sticky{position:sticky;top:var(--orbit-sticky-top,0px);height:max(100svh,var(--orbit-stage-min,620px));isolation:isolate}
.diag-orbit__geometry{position:absolute;inset:0;overflow:clip;pointer-events:none}
.diag-orbit__arc-field{position:absolute;inset:0;pointer-events:none}
.diag-orbit__ring,.diag-orbit__nodes{position:absolute;left:var(--orbit-center-x,-160px);top:50%;width:var(--orbit-size);aspect-ratio:1;transform:translate(-50%,-50%)}
.diag-orbit__ring{border:1px solid var(--line);border-radius:50%;opacity:.55}
.diag-orbit__dot{position:absolute;left:0;top:0;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:var(--accent);pointer-events:none;will-change:transform}
.diag-orbit__nodes{pointer-events:none}
.diag-orbit__node{position:absolute;left:50%;top:50%;width:98px;height:98px;padding:0;border:0;background:transparent;color:var(--muted);cursor:pointer;pointer-events:auto;transform:translate3d(calc(-50% + var(--orbit-x)),calc(-50% + var(--orbit-y)),0)}
.diag-orbit__node:before{content:none;position:absolute;left:50%;top:50%;border-radius:50%;background:var(--accent);transform:translate(-50%,-50%)}
.diag-orbit__node>span{position:absolute;left:calc(50% + 32px);top:50%;width:64px;text-align:center;transform:translate3d(calc(-50% + var(--number-offset-x)),calc(-50% + var(--number-offset-y)),0);font-family:'DIAG Geist','DIAG Orbit Sans',Geist,Arial,sans-serif;font-size:28px;font-weight:400;letter-spacing:-.04em;line-height:1.13;color:var(--muted);opacity:.3;transition:opacity .18s,color .18s}
.diag-orbit__digits{display:block}
.diag-orbit__node.is-active{z-index:2;color:var(--accent)}
.diag-orbit__node:not(.is-displayed){visibility:hidden;pointer-events:none}
.diag-orbit__node:hover>span{opacity:.65}
.diag-orbit__node.is-displayed{left:calc(50% + var(--orbit-diagnosis-x,52vw) - var(--orbit-center-x,-160px));top:calc(50% + var(--orbit-content-y,174px) - var(--orbit-center-y,50vh));width:var(--orbit-numeral-width,44px);height:42px;transform:none}
.diag-orbit__node.is-displayed>span{left:0;top:0;width:max-content;font-size:36px;text-align:left;color:var(--accent);opacity:1;transition:none;transform:none}
.diag-orbit__node.is-label-hidden>span{opacity:0}
.diag-orbit__content{position:absolute;left:calc(var(--orbit-diagnosis-x,52vw) + var(--orbit-numeral-width,44px) + 30px);width:calc(40% - clamp(32px,8.333vw,160px));top:47%;transform:translate3d(0,-50%,0)}
.diag-orbit__panels{display:grid}
.diag-orbit__panel{grid-area:1/1;visibility:hidden;pointer-events:none;min-width:0;align-self:start}
.diag-orbit__panel.is-shown{visibility:visible;pointer-events:auto}
.diag-orbit .diag-orbit__problem{font-family:'DIAG Instrument','DIAG Orbit Serif','Instrument Serif',Georgia,serif;font-size:clamp(32px,2.85vw,42px);line-height:1.13;letter-spacing:-.02em;white-space:pre-line;text-wrap:pretty}
.diag-orbit .diag-orbit__rebuild,.diag-orbit .diag-orbit__lead{font-family:'DIAG Geist','DIAG Orbit Sans',Geist,Arial,sans-serif;font-size:20px;line-height:1.55;letter-spacing:-.2px;color:var(--muted);text-wrap:pretty}
.diag-orbit .diag-orbit__rebuild{margin-top:24px}
.diag-orbit .diag-orbit__lead{margin-top:24px}
.diag-orbit .diag-orbit__thought{margin-top:10px;font-family:'DIAG Instrument','DIAG Orbit Serif','Instrument Serif',Georgia,serif;font-size:26px;line-height:1.25;font-style:italic;letter-spacing:-.2px;color:var(--ink);text-wrap:pretty}
.diag-orbit__mobile-nav{display:none}
@media(scripting:enabled){
 .diag-orbit:not([data-orbit-ready]) :is(.diag-orbit__geometry,.diag-orbit__mobile-nav,.diag-orbit__content){visibility:hidden}
 .diag-orbit:not([data-orbit-ready]) .diag-orbit__panel.is-shown{visibility:hidden}
}
.diag-orbit button:focus-visible{outline:1px solid var(--accent);outline-offset:5px}
.diag-orbit.is-canvas .diag-orbit__track{height:auto}
.diag-orbit.is-canvas .diag-orbit__sticky{position:relative;top:0;height:max(820px,var(--orbit-stage-min,620px))}
@media(min-width:901px) and (max-width:1150px){.diag-orbit__content{width:35%}.diag-orbit__node>span{font-size:26px}.diag-orbit__node.is-displayed>span{font-size:34px}.diag-orbit .diag-orbit__rebuild,.diag-orbit .diag-orbit__lead{font-size:18px}}
@media(max-width:900px){
 .diag-orbit{padding-top:48px;display:flow-root;position:relative;z-index:1}
 .diag-orbit .diag-orbit__heading{padding:0 24px;font-size:32px;max-width:620px}
 .diag-orbit__track{margin-top:32px;height:calc(100svh + 4200px);margin-bottom:calc(0px - var(--orbit-mobile-tail-trim,0px))}
 .diag-orbit__sticky{padding:50px 0;box-sizing:border-box}
 .diag-orbit__geometry{position:absolute;inset:0;display:block;overflow:clip}
 .diag-orbit__ring,.diag-orbit__nodes{left:var(--orbit-center-x);top:50%;width:var(--orbit-size)}
 .diag-orbit__ring{top:var(--orbit-mobile-center-y,50%)}
 .diag-orbit__mobile-dot{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;shape-rendering:geometricPrecision}
 .diag-orbit__nodes{inset:0;width:100%;height:100%;aspect-ratio:auto;transform:none}
 .diag-orbit__mobile-nav{display:none}
 .diag-orbit__node.is-displayed{left:calc(40% - 56px);top:calc(50% - var(--orbit-panel-height)/2);width:44px;height:44px;transform:none}
 .diag-orbit__node.is-displayed>span{left:0;top:0;font-size:clamp(22px,7vw,28px);transform:none}
 .diag-orbit__mobile-nav button{display:grid;place-items:center;min-width:40px;min-height:44px;padding:0;border:0;background:transparent;color:var(--muted);font:400 20px/1 'DIAG Geist','DIAG Orbit Sans',Geist,Arial,sans-serif;letter-spacing:-.3px;cursor:pointer}
 .diag-orbit__mobile-nav button.is-active{color:var(--accent)}
 .diag-orbit__content{position:absolute;left:40%;top:50%;width:58%;max-width:none;margin:0;transform:translateY(-50%)}
 .diag-orbit .diag-orbit__problem{font-size:32px;line-height:1.15;max-width:510px;white-space:normal}
 .diag-orbit .diag-orbit__rebuild,.diag-orbit .diag-orbit__lead{font-size:18px;line-height:1.55;letter-spacing:-.1px}
 .diag-orbit .diag-orbit__rebuild{margin-top:20px}
 .diag-orbit .diag-orbit__lead{margin-top:20px}
 .diag-orbit .diag-orbit__thought{font-size:25px;line-height:1.25;margin-top:10px}
 .diag-orbit.is-canvas .diag-orbit__sticky{height:max(680px,var(--orbit-stage-min,620px))}
}
@media(min-width:768px) and (max-width:900px){.diag-orbit__content{left:58%;width:40%}.diag-orbit__node.is-displayed{left:calc(58% - 64px)}.diag-orbit__node.is-displayed>span{font-size:34px}}
@media(max-width:767px){.diag-orbit .diag-orbit__content{left:calc(40% - 4px)!important}}
@media(max-width:767px){.diag-orbit__node:first-child.is-displayed>span{width:1.2em;text-align:right}}
@media(max-width:480px){.diag-orbit .diag-orbit__heading{font-size:30px}.diag-orbit .diag-orbit__problem{font-size:30px}.diag-orbit .diag-orbit__rebuild,.diag-orbit .diag-orbit__lead{font-size:17px}.diag-orbit .diag-orbit__thought{font-size:24px}}
@media(max-width:359px){.diag-orbit .diag-orbit__heading{padding-inline:20px;font-size:28px}.diag-orbit__sticky{padding-inline:20px}.diag-orbit .diag-orbit__problem{font-size:28px}.diag-orbit__mobile-nav button{min-width:38px;font-size:19px}}
@media(max-width:767px) and (max-height:620px){
 .diag-orbit__sticky{top:0}
 .diag-orbit .diag-orbit__problem{font-size:24px}
 .diag-orbit .diag-orbit__rebuild,.diag-orbit .diag-orbit__lead{font-size:16px;line-height:1.5}
 .diag-orbit .diag-orbit__thought{font-size:22px;line-height:1.2}
 .diag-orbit .diag-orbit__rebuild,.diag-orbit .diag-orbit__lead{margin-top:16px}
}
@media(prefers-reduced-motion:reduce){.diag-orbit *,.diag-orbit *:before{transition:none!important;scroll-behavior:auto!important}.diag-orbit__panels{transform:none!important;opacity:1!important}}
`

// @framerSupportedLayoutWidth any
// @framerSupportedLayoutHeight auto
// @framerIntrinsicWidth 1440
// @framerIntrinsicHeight 1000
export default function DIAGDiagnosticOrbit(props: OrbitProps) {
    return (
        <DecisionSequenceOrbit
            {...props}
            isCanvas={
                RenderTarget.current() === RenderTarget.canvas ||
                props.isCanvas === true
            }
        />
    )
}
