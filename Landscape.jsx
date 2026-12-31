// 主题缩略图与首页横幅共用本地矢量图，随容器裁切，无需联网取图。
function Blossom({ x, y, r }) {
    return (
        <g transform={`translate(${x} ${y}) scale(${r})`}>
            {[0, 72, 144, 216, 288].map((a) => (
                <path
                    key={a}
                    transform={'rotate(' + a + ')'}
                    fill="#fff6fa"
                    stroke="#ffbed7"
                    strokeWidth=".7"
                    d="M0 0Q-18-12-5-24L0-20 5-24Q18-12 0 0"
                />
            ))}
            <circle r="4" fill="#ec849e" />
        </g>
    )
}
function Pines({ offset }) {
    return (
        <g transform={'translate(0 ' + offset + ')'}>
            {Array.from({ length: 26 }, (_, i) => (
                <path
                    key={i}
                    transform={`translate(${10 + i * 16} ${175 + 30 * Math.sin(i / 6)}) scale(${0.45 + ((i * 17) % 12) / 20})`}
                    d="M0-72 12-44 6-44 18-20 11-20 23 4 -23 4 -11-20 -18-20 -6-44 -12-44Z"
                />
            ))}
        </g>
    )
}
export function Landscape({ theme }) {
    if (theme < 5) return null
    return (
        <div className={'vista vista' + theme} aria-hidden="true">
            {theme === 5 ? (
                <>
                    <i />
                    <i />
                    <i />
                </>
            ) : (
                <svg viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
                    {theme === 6 && (
                        <>
                            <circle cx="185" cy="75" r="53" fill="#fff2e6" />
                            <path fill="#d49abb" d="m0 148 106-32 38 4 55-32 66 34 45-8 90 24V180H0" />
                            <path fill="#fff4f4" d="m162 109 37-21 38 19-26-7-8 5-9-6-13 8z" />
                            <path fill="#a17eaa" d="M0 140Q80 117 195 151T400 132V180H0" />
                            <path
                                fill="none"
                                stroke="#834969"
                                strokeWidth="5"
                                d="M420 6Q308 16 270 51T172 59M349 23Q360 72 307 98M248 62Q239 38 207 28"
                            />
                            {[
                                [346, 15, 1.7],
                                [374, 53, 1.2],
                                [289, 33, 1],
                                [264, 61, 0.85],
                                [222, 40, 0.6],
                                [194, 58, 0.45],
                                [318, 92, 0.86],
                                [298, 104, 0.5],
                                [388, 122, 0.4],
                                [220, 120, 0.25],
                                [154, 77, 0.35],
                                [121, 36, 0.6],
                            ].map(([x, y, r]) => (
                                <Blossom key={x} {...{ x, y, r }} />
                            ))}
                        </>
                    )}
                    {theme === 7 && (
                        <>
                            <circle cx="264" cy="77" r="32" fill="#fff0cf" />
                            <path fill="#4085c3" d="M0 72 77 87 97 80 207 104 310 94 398 59 400 180H0" />
                            <path fill="#236399" d="M0 105H400V180H0" />
                            <path
                                fill="#43c8df"
                                d="M0 111Q162 140 400 112Q245 154 0 128M100 160Q270 125 400 129L400 155Q320 134 100 160"
                            />
                            <path fill="#ffe5c4" d="m229 108 68 0-45 4 35 4-45 1 21-3z" />
                            <path fill="#fffafa" d="m187 60-31 54 31-3zm5 12 22 42-22-3z" />
                            <path
                                fill="#072d68"
                                d="m151 117 69-1-15 9h-45zm-47-80q8-2 15 6 4-8 15-10-11 5-15 16-6-9-15-12"
                            />
                        </>
                    )}
                    {theme === 8 && (
                        <>
                            <circle cx="187" cy="60" r="38" fill="#fff3c1" />
                            <path fill="#78bfa7" d="M0 70 84 42 180 88 257 55 400 96V180H0" />
                            <path fill="#4e9a86" d="M0 84Q70 53 200 108L337 64 400 87V180H0" />
                            <path fill="#bcf4db" d="M0 105H400L233 176Z" />
                            <g fill="#33796c">
                                <Pines offset={-14} />
                            </g>
                            <path fill="#12584d" d="M0 129Q142 230 400 112V180H0" />
                            <g fill="#12584d">
                                <Pines offset={18} />
                            </g>
                        </>
                    )}
                    {theme === 9 && (
                        <>
                            {Array.from({ length: 58 }, (_, i) => (
                                <circle
                                    key={i}
                                    cx={(i * 53) % 400}
                                    cy={(i * i * 11) % 139}
                                    r={i % 4 === 0 ? 1.2 : 0.6}
                                    fill="white"
                                />
                            ))}
                            <path
                                fill="#75f8e5"
                                opacity=".38"
                                d="M-20 20Q120 131 209 60T420 25L420 -5Q352-44 197 46T-20 20"
                            />
                            <path
                                fill="none"
                                stroke="#bdffff"
                                opacity=".62"
                                d="M-20 20Q120 131 209 60T420 25"
                            />
                            <path
                                fill="#8178d6"
                                d="M0 161 62 96 104 137 159 114 207 140 326 86 400 116V180H0"
                            />
                            <path fill="#35356a" d="M0 101 80 120 196 168 289 124 318 131 400 83V180H0" />
                            <path fill="#151f49" d="M0 142 204 173 400 126V180H0" />
                        </>
                    )}
                </svg>
            )}
        </div>
    )
}
