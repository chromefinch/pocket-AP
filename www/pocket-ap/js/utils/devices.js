// Theme-matched technical line-art device illustrations (RaspAP CAD style + GL.iNet hardware profiles).
// Automatically selects the matching vector by OpenWrt `board_name` (from `system.board`).

function renderGlMt3000Svg({ online, apUp }) {
  const ledFill = online ? 'var(--led-up, #a1ec38)' : apUp ? 'var(--led-warn, #ffbf00)' : 'var(--text-light)';
  const ledGlow = online ? 'filter="url(#pap-led-glow)"' : '';

  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GL.iNet GL-MT3000 (Beryl AX)">
      <defs>
        <filter id="pap-led-glow" x="-60%" y="-120%" width="220%" height="340%">
          <feGaussianBlur stdDeviation="2.5" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>

      <!-- Soft ground shadow -->
      <ellipse cx="136" cy="166" rx="92" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- BACK-LEFT UPRIGHT PADDLE ANTENNA (180-deg folding paddle) -->
      <g>
        <!-- Antenna body (depth side) -->
        <path d="M 33 34 C 33 17, 49 12, 57 18 L 62 21 C 66 24, 68 30, 68 39 L 70 112 C 70 120, 65 127, 56 128 L 47 127 C 39 125, 35 118, 35 109 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <!-- Antenna front face -->
        <path d="M 41 36 C 41 21, 53 16, 61 21 C 66 24, 68 31, 68 39 L 70 110 C 70 119, 63 127, 55 127 C 46 127, 42 120, 42 111 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.8" stroke-linejoin="round"/>
        <!-- Inner recessed antenna groove -->
        <path d="M 46 40 C 46 28, 55 24, 61 28 C 63 30, 64 34, 64 40 L 65 98 C 65 104, 61 109, 55 109 C 50 109, 47 104, 47 98 Z"
              fill="none" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>
      </g>

      <!-- RUBBER FEET (subtle rounded pads under chassis) -->
      <path d="M 59 135 C 61 141, 71 142, 74 138" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M 149 158 C 151 164, 161 165, 165 160" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>

      <!-- MAIN GL-MT3000 PILLOWY ROUNDED CHASSIS (3/4 isometric perspective) -->
      <g>
        <!-- Outer chassis silhouette -->
        <path d="M 44 104
                 C 43 87, 52 75, 68 70
                 L 116 57
                 C 131 53, 146 54, 162 59
                 L 216 74
                 C 231 79, 240 91, 239 109
                 C 238 124, 229 135, 214 141
                 L 182 154
                 C 168 159, 154 160, 139 156
                 L 60 135
                 C 48 131, 43 120, 44 104 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Subtle top pillow highlight surface -->
        <path d="M 55 92
                 C 57 81, 65 75, 76 72
                 L 119 60
                 C 132 57, 145 58, 158 62
                 L 210 77
                 C 220 80, 226 86, 227 93
                 C 224 96, 218 99, 210 102
                 L 174 114
                 C 161 118, 147 119, 133 115
                 L 64 98
                 C 58 96, 55 94, 55 92 Z"
              fill="var(--accent-soft)" opacity="0.45"/>

        <!-- Lower belly shading -->
        <path d="M 45 113
                 L 140 139
                 C 155 143, 169 142, 182 137
                 L 234 116
                 C 232 128, 224 136, 212 141
                 L 181 153
                 C 168 158, 154 159, 139 155
                 L 60 134
                 C 50 130, 45 122, 45 113 Z"
              fill="var(--surface-alt)" opacity="0.65"/>

        <!-- Front parting seam across rounded nose -->
        <path d="M 44 110 L 140 136 C 151 139, 160 139, 168 137"
              fill="none" stroke="var(--accent)" stroke-width="1.25" opacity="0.8"/>

        <!-- CENTER FRONT STATUS LED (Beryl AX signature slim pill light) -->
        <path d="M 86 121.5 L 104 126.4 C 106 127, 106 130.2, 103.5 129.8 L 85.5 124.9 C 83.6 124.3, 83.8 121, 86 121.5 Z"
              fill="${ledFill}" stroke="var(--accent)" stroke-width="1.1" ${ledGlow}/>

        <!-- RIGHT SIDE RECESSED LOUVERED VENT PANEL -->
        <g>
          <path d="M 192 98 L 226 87 C 234 85, 237 94, 236 106 C 235 118, 230 125, 222 128 L 190 140 C 185 142, 182 136, 183 126 L 185 107 C 186 102, 188 99, 192 98 Z"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4" stroke-linejoin="round"/>
          <!-- Vertical cooling vent slats following perspective -->
          <g stroke="var(--accent)" stroke-width="1.15" stroke-linecap="round" opacity="0.72">
            <line x1="192" y1="103" x2="191" y2="134"/>
            <line x1="197" y1="101" x2="196" y2="132"/>
            <line x1="202" y1="99.5" x2="201" y2="130"/>
            <line x1="207" y1="98" x2="206" y2="128"/>
            <line x1="212" y1="96.5" x2="211" y2="126"/>
            <line x1="217" y1="95" x2="216" y2="124"/>
            <line x1="222" y1="93.5" x2="221" y2="122"/>
            <line x1="227" y1="92.5" x2="226" y2="119"/>
            <line x1="231.5" y1="94" x2="230.5" y2="115"/>
          </g>
        </g>
      </g>

      <!-- FRONT-RIGHT UPRIGHT PADDLE ANTENNA (hero foreground with WiFi 6 mark) -->
      <g>
        <!-- Left 3D edge thickness -->
        <path d="M 164 49
                 C 164 31, 178 25, 188 31
                 L 195 34
                 C 200 37, 203 44, 203 54
                 L 199 144
                 C 199 156, 190 164, 179 163
                 L 171 161
                 C 163 158, 160 150, 160 139 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>
        <!-- Front face of paddle antenna -->
        <path d="M 173 52
                 C 173 36, 186 29, 195 34
                 C 200 37, 203 44, 203 54
                 L 199 143
                 C 199 155, 190 163, 181 162
                 C 173 161, 170 153, 170 142 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <!-- Inner pill inset -->
        <path d="M 178 55
                 C 178 42, 188 37, 194 41
                 C 197 43, 198 47, 198 54
                 L 195 123
                 C 195 131, 190 136, 184 136
                 C 179 135, 176 130, 176 122 Z"
              fill="none" stroke="var(--accent)" stroke-width="1" opacity="0.5"/>
        <!-- Vertical WiFi 6 marking on right paddle (matching real GL-MT3000) -->
        <g transform="translate(188, 76) rotate(-89)">
          <text x="0" y="3.5" text-anchor="middle" fill="var(--accent)" font-family="var(--font-sans)" font-size="9.5" font-weight="700" letter-spacing="0.4">WiFi</text>
          <rect x="14" y="-5" width="11" height="11" rx="2" fill="var(--accent)"/>
          <text x="19.5" y="3.2" text-anchor="middle" fill="var(--surface)" font-family="var(--font-sans)" font-size="8.5" font-weight="800">6</text>
        </g>
      </g>
    </svg>
  `;
}

function ledMeta({ online, apUp }) {
  return {
    ledFill: online ? 'var(--led-up, #a1ec38)' : apUp ? 'var(--led-warn, #ffbf00)' : 'var(--text-light)',
    ledGlow: online ? 'filter="url(#pap-led-glow)"' : ''
  };
}

const LED_GLOW_DEFS = `
      <defs>
        <filter id="pap-led-glow" x="-60%" y="-120%" width="220%" height="340%">
          <feGaussianBlur stdDeviation="2.5" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>`;

// GL.iNet GL-AXT1800 (Slate AX) — shares the iconic GL-MT3000 travel silhouette
// with the longer continuous front status lightbar across the nose.
function renderGlAxt1800Svg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GL.iNet GL-AXT1800 (Slate AX)">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="136" cy="166" rx="92" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- BACK-LEFT UPRIGHT PADDLE ANTENNA (180-deg folding paddle) -->
      <g>
        <path d="M 33 34 C 33 17, 49 12, 57 18 L 62 21 C 66 24, 68 30, 68 39 L 70 112 C 70 120, 65 127, 56 128 L 47 127 C 39 125, 35 118, 35 109 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <path d="M 41 36 C 41 21, 53 16, 61 21 C 66 24, 68 31, 68 39 L 70 110 C 70 119, 63 127, 55 127 C 46 127, 42 120, 42 111 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M 46 40 C 46 28, 55 24, 61 28 C 63 30, 64 34, 64 40 L 65 98 C 65 104, 61 109, 55 109 C 50 109, 47 104, 47 98 Z"
              fill="none" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>
      </g>

      <!-- RUBBER FEET -->
      <path d="M 59 135 C 61 141, 71 142, 74 138" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M 149 158 C 151 164, 161 165, 165 160" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>

      <!-- MAIN GL-AXT1800 ROUNDED CHASSIS -->
      <g>
        <path d="M 44 104
                 C 43 87, 52 75, 68 70
                 L 116 57
                 C 131 53, 146 54, 162 59
                 L 216 74
                 C 231 79, 240 91, 239 109
                 C 238 124, 229 135, 214 141
                 L 182 154
                 C 168 159, 154 160, 139 156
                 L 60 135
                 C 48 131, 43 120, 44 104 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Subtle top highlight surface -->
        <path d="M 55 92
                 C 57 81, 65 75, 76 72
                 L 119 60
                 C 132 57, 145 58, 158 62
                 L 210 77
                 C 220 80, 226 86, 227 93
                 C 224 96, 218 99, 210 102
                 L 174 114
                 C 161 118, 147 119, 133 115
                 L 64 98
                 C 58 96, 55 94, 55 92 Z"
              fill="var(--accent-soft)" opacity="0.45"/>

        <!-- Lower belly shading -->
        <path d="M 45 113
                 L 140 139
                 C 155 143, 169 142, 182 137
                 L 234 116
                 C 232 128, 224 136, 212 141
                 L 181 153
                 C 168 158, 154 159, 139 155
                 L 60 134
                 C 50 130, 45 122, 45 113 Z"
              fill="var(--surface-alt)" opacity="0.65"/>

        <!-- Front parting seam -->
        <path d="M 44 110 L 140 136 C 151 139, 160 139, 168 137"
              fill="none" stroke="var(--accent)" stroke-width="1.25" opacity="0.8"/>

        <!-- LONGER SLATE AX FRONT STATUS LIGHTBAR -->
        <path d="M 65 115.8 L 130 133.4 C 132.2 134, 131.6 137.4, 129.2 136.8 L 64.2 119.2 C 62 118.6, 62.6 115.2, 65 115.8 Z"
              fill="${ledFill}" stroke="var(--accent)" stroke-width="1.1" ${ledGlow}/>

        <!-- RIGHT SIDE RECESSED LOUVERED VENT PANEL -->
        <g>
          <path d="M 192 98 L 226 87 C 234 85, 237 94, 236 106 C 235 118, 230 125, 222 128 L 190 140 C 185 142, 182 136, 183 126 L 185 107 C 186 102, 188 99, 192 98 Z"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4" stroke-linejoin="round"/>
          <g stroke="var(--accent)" stroke-width="1.15" stroke-linecap="round" opacity="0.72">
            <line x1="192" y1="103" x2="191" y2="134"/>
            <line x1="197" y1="101" x2="196" y2="132"/>
            <line x1="202" y1="99.5" x2="201" y2="130"/>
            <line x1="207" y1="98" x2="206" y2="128"/>
            <line x1="212" y1="96.5" x2="211" y2="126"/>
            <line x1="217" y1="95" x2="216" y2="124"/>
            <line x1="222" y1="93.5" x2="221" y2="122"/>
            <line x1="227" y1="92.5" x2="226" y2="119"/>
            <line x1="231.5" y1="94" x2="230.5" y2="115"/>
          </g>
        </g>
      </g>

      <!-- FRONT-RIGHT UPRIGHT PADDLE ANTENNA -->
      <g>
        <path d="M 164 49
                 C 164 31, 178 25, 188 31
                 L 195 34
                 C 200 37, 203 44, 203 54
                 L 199 144
                 C 199 156, 190 164, 179 163
                 L 171 161
                 C 163 158, 160 150, 160 139 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>
        <path d="M 173 52
                 C 173 36, 186 29, 195 34
                 C 200 37, 203 44, 203 54
                 L 199 143
                 C 199 155, 190 163, 181 162
                 C 173 161, 170 153, 170 142 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 178 55
                 C 178 42, 188 37, 194 41
                 C 197 43, 198 47, 198 54
                 L 195 123
                 C 195 131, 190 136, 184 136
                 C 179 135, 176 130, 176 122 Z"
              fill="none" stroke="var(--accent)" stroke-width="1" opacity="0.5"/>
        <g transform="translate(188, 76) rotate(-89)">
          <text x="0" y="3.5" text-anchor="middle" fill="var(--accent)" font-family="var(--font-sans)" font-size="9.5" font-weight="700" letter-spacing="0.4">WiFi</text>
          <rect x="14" y="-5" width="11" height="11" rx="2" fill="var(--accent)"/>
          <text x="19.5" y="3.2" text-anchor="middle" fill="var(--surface)" font-family="var(--font-sans)" font-size="8.5" font-weight="800">6</text>
        </g>
      </g>
    </svg>
  `;
}

// GL.iNet GL-MT6000 (Flint 2) — sculpted stealth desktop router with flat rear edge,
// 4 tall faceted flat-top antennas across the back, central top vent ribs, winged shoulders,
// twin front chin intake grilles, left-side USB 3.0 recess, and centered front LED tick.
function renderGlMt6000Svg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GL.iNet GL-MT6000 (Flint 2)">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="134" cy="169" rx="104" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- 4 TALL FACETED FLAT-TOP ANTENNAS ALONG FLAT REAR EDGE -->
      <g>
        <!-- Antenna 1 (far left) -->
        <path d="M 33 27 L 42 25 L 48 27 L 53 108 L 36 112 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 39 27 L 48 27 L 53 108 L 43 110 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>

        <!-- Antenna 2 (inner left) -->
        <path d="M 79 20 L 88 18 L 94 20 L 98 99 L 82 103 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 85 20 L 94 20 L 98 99 L 88 101 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>

        <!-- Antenna 3 (inner right) -->
        <path d="M 123 18 L 132 16 L 138 18 L 140 94 L 125 97 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 129 18 L 138 18 L 140 94 L 130 96 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>

        <!-- Antenna 4 (far right) -->
        <path d="M 171 21 L 180 19 L 186 21 L 185 98 L 169 96 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 177 21 L 186 21 L 185 98 L 175 97 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>
      </g>

      <!-- MAIN GL-MT6000 SCULPTED CHASSIS (flat rear edge, winged shoulders, twin front chin vents) -->
      <g>
        <!-- Outer body silhouette -->
        <path d="M 30 112
                 L 72 95
                 L 158 84
                 L 198 93
                 L 240 124
                 L 240 132
                 L 231 144
                 L 190 151
                 L 180 152
                 L 132 160
                 L 122 164
                 L 72 172
                 L 66 169
                 L 34 137
                 L 30 120 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Top stealth deck surface -->
        <path d="M 32 113
                 L 74 96
                 L 158 85
                 L 198 94
                 L 239 124
                 L 70 154 Z"
              fill="var(--accent-soft)" opacity="0.45" stroke="var(--accent)" stroke-width="1.25" stroke-linejoin="round"/>

        <!-- Left & right sculpted angular wing creases -->
        <path d="M 76 96 L 106 146" fill="none" stroke="var(--accent)" stroke-width="1.35" opacity="0.7"/>
        <path d="M 164 86 L 204 130" fill="none" stroke="var(--accent)" stroke-width="1.35" opacity="0.7"/>

        <!-- Recessed left shoulder triangular intake vent -->
        <path d="M 41 118 L 71 115 L 92 138 L 62 121 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.2" stroke-linejoin="round"/>
        <!-- Recessed right shoulder intake notch -->
        <path d="M 184 99 L 203 97 L 194 107 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.2" stroke-linejoin="round"/>

        <!-- Wide central parallel top vent ribs running rear-to-front -->
        <g stroke="var(--accent)" stroke-width="1.25" stroke-linecap="round" opacity="0.75">
          <line x1="96" y1="95" x2="139" y2="139"/>
          <line x1="103" y1="94" x2="146" y2="138"/>
          <line x1="110" y1="93" x2="153" y2="137"/>
          <line x1="117" y1="92" x2="160" y2="135.5"/>
          <line x1="124" y1="91" x2="167" y2="134"/>
          <line x1="131" y1="90" x2="174" y2="133"/>
          <line x1="138" y1="89" x2="181" y2="132"/>
          <line x1="145" y1="88" x2="188" y2="130.5"/>
        </g>

        <!-- Small centered GL-MT6000 nameplate + vertical slim LED tick at front of center ribs -->
        <path d="M 142 126 L 166 122 L 176 135 L 151 139 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1" opacity="0.9"/>
        <line x1="160" y1="131" x2="164" y2="135" stroke="${ledFill}" stroke-width="2.6" stroke-linecap="round" ${ledGlow}/>

        <!-- Front beveled lip & lower chin skirt -->
        <path d="M 31 119 L 70 155 L 239 126 L 239 132 L 231 144 L 190 151 L 180 152 L 132 160 L 122 164 L 72 172 L 66 169 L 34 137 Z"
              fill="var(--surface-alt)" opacity="0.72" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
        <path d="M 31 119 L 70 155 L 239 126" fill="none" stroke="var(--accent)" stroke-width="1.4"/>

        <!-- Front chin left louvered intake grille -->
        <g>
          <path d="M 73 160 L 130 150 L 124 162 L 76 170 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="1.25" stroke-linejoin="round"/>
          <g stroke="var(--accent)" stroke-width="1.15" stroke-linecap="round" opacity="0.75">
            <line x1="80" y1="160" x2="82" y2="168"/>
            <line x1="86" y1="159" x2="88" y2="167"/>
            <line x1="92" y1="158" x2="94" y2="166"/>
            <line x1="98" y1="157" x2="100" y2="165"/>
            <line x1="104" y1="156" x2="106" y2="164"/>
            <line x1="110" y1="155" x2="112" y2="163"/>
            <line x1="116" y1="154" x2="118" y2="162"/>
            <line x1="122" y1="153" x2="124" y2="161"/>
          </g>
        </g>

        <!-- Front chin right louvered intake grille -->
        <g>
          <path d="M 192 139 L 234 132 L 228 142 L 190 149 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="1.25" stroke-linejoin="round"/>
          <g stroke="var(--accent)" stroke-width="1.15" stroke-linecap="round" opacity="0.75">
            <line x1="196" y1="139.5" x2="195" y2="147"/>
            <line x1="202" y1="138.5" x2="201" y2="146"/>
            <line x1="208" y1="137.5" x2="207" y2="145"/>
            <line x1="214" y1="136.5" x2="213" y2="144"/>
            <line x1="220" y1="135.5" x2="219" y2="143"/>
            <line x1="226" y1="134.5" x2="225" y2="142"/>
          </g>
        </g>

        <!-- Left side USB 3.0 recess + diagonal cooling slots -->
        <path d="M 41 131 L 50 140 L 50 148 L 41 139 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.2" stroke-linejoin="round"/>
        <g stroke="var(--accent)" stroke-width="1.1" stroke-linecap="round" opacity="0.7">
          <line x1="54" y1="146" x2="64" y2="156"/>
          <line x1="54" y1="150" x2="64" y2="160"/>
          <line x1="54" y1="154" x2="64" y2="164"/>
        </g>
      </g>
    </svg>
  `;
}

// GL.iNet GL-A1300 (Slate Plus) / GL-AR750S (Slate) / GL-MT1300 (Beryl) —
// rounded-nose travel chassis with full-width recessed diagonal louvered side vent,
// 2 upright pill paddles at front corners, and a single long sleek front LED lightbar.
function renderGlSlateClassicSvg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GL.iNet GL-A1300 (Slate Plus)">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="134" cy="166" rx="96" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- FAR-RIGHT UPRIGHT PILL PADDLE ANTENNA (front-right corner) -->
      <g>
        <path d="M 210 34 C 210 21, 224 16, 232 22 L 236 25 C 240 28, 241 34, 241 42 L 240 112 C 240 121, 233 128, 224 128 L 216 126 C 210 123, 208 117, 208 109 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <path d="M 211 36 C 211 24, 222 19, 230 23 C 235 26, 237 32, 237 40 L 236 111 C 236 120, 229 127, 221 127 C 214 127, 210 120, 210 112 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.8" stroke-linejoin="round"/>
      </g>

      <!-- RUBBER FEET -->
      <path d="M 106 161 C 109 166, 118 166, 121 161" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M 200 137 C 203 142, 212 142, 215 137" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>

      <!-- MAIN GL-A1300 ROUNDED-NOSE CHASSIS (3/4 front-left view matching product profile) -->
      <g>
        <!-- Outer body silhouette -->
        <path d="M 27 115
                 C 27 99, 36 90, 50 86
                 L 146 66
                 C 159 63, 171 64, 183 69
                 L 228 87
                 C 237 91, 241 100, 240 112
                 C 239 124, 231 132, 218 136
                 L 124 162
                 C 112 165, 100 165, 88 160
                 L 40 140
                 C 30 136, 27 127, 27 115 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Smooth flat top deck curving into front nose -->
        <path d="M 46 91
                 L 148 70
                 C 160 67, 171 68, 182 72
                 L 221 88
                 C 226 91, 226 96, 218 99
                 L 122 125
                 C 110 128, 98 128, 87 123
                 L 46 104
                 C 39 100, 39 93, 46 91 Z"
              fill="var(--accent-soft)" opacity="0.45"/>

        <!-- Lower front curved belly shading -->
        <path d="M 102 144
                 L 239 109
                 C 239 122, 231 131, 218 136
                 L 124 162
                 C 114 165, 105 165, 96 162
                 L 102 144 Z"
              fill="var(--surface-alt)" opacity="0.65"/>

        <!-- Front horizontal parting seam curving across nose -->
        <path d="M 106 143 L 239 108" fill="none" stroke="var(--accent)" stroke-width="1.25" opacity="0.82"/>

        <!-- SINGLE LONG SLEEK FRONT LED LIGHTBAR (signature GL-A1300 light strip) -->
        <path d="M 134 134.5 L 222 111.5 C 224.2 110.9, 224.8 114.2, 222.5 114.8 L 134.5 137.8 C 132.2 138.4, 131.8 135.1, 134 134.5 Z"
              fill="${ledFill}" stroke="var(--accent)" stroke-width="1.1" ${ledGlow}/>

        <!-- LEFT SIDE RECESSED PILL GRILLE WITH DIAGONAL LOUVER SLATS -->
        <g>
          <path d="M 44 102
                   L 96 124
                   C 107 129, 111 139, 109 149
                   C 107 158, 98 161, 87 156
                   L 40 136
                   C 31 132, 28 123, 30 113
                   C 32 104, 37 99, 44 102 Z"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>
          <!-- Diagonal cooling slats matching GL-A1300 side panel -->
          <g stroke="var(--accent)" stroke-width="1.35" stroke-linecap="round" opacity="0.78">
            <line x1="37" y1="108" x2="46" y2="133"/>
            <line x1="43" y1="107" x2="53" y2="136"/>
            <line x1="49" y1="109" x2="60" y2="139"/>
            <line x1="56" y1="112" x2="67" y2="142"/>
            <line x1="63" y1="115" x2="74" y2="145"/>
            <line x1="70" y1="118" x2="81" y2="148"/>
            <line x1="77" y1="121" x2="88" y2="151"/>
            <line x1="84" y1="124" x2="95" y2="154"/>
            <line x1="91" y1="127" x2="101" y2="154"/>
            <line x1="98" y1="131" x2="105" y2="151"/>
          </g>
        </g>
      </g>

      <!-- FOREGROUND-LEFT UPRIGHT PILL PADDLE ANTENNA (front-left corner hero) -->
      <g>
        <!-- Right 3D thickness -->
        <path d="M 79 52
                 C 79 38, 91 32, 100 37
                 L 106 40
                 C 111 43, 113 49, 113 58
                 L 113 142
                 C 113 153, 105 161, 95 160
                 L 87 158
                 C 80 155, 77 148, 77 139 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>
        <!-- Front pill face -->
        <path d="M 79 53
                 C 79 40, 89 34, 98 39
                 C 103 42, 105 48, 105 56
                 L 105 141
                 C 105 152, 98 159, 90 158
                 C 82 157, 79 150, 79 140 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <!-- Subtle inner flat bevel on paddle -->
        <path d="M 84 57
                 C 84 47, 91 43, 96 46
                 C 99 48, 100 52, 100 58
                 L 100 124
                 C 100 131, 96 136, 91 135
                 C 86 134, 84 129, 84 122 Z"
              fill="none" stroke="var(--accent)" stroke-width="1" opacity="0.5"/>
      </g>
    </svg>
  `;
}

// GL.iNet GL-MT2500 (Brume 2) —
// sleek antenna-less pocket aluminum/matte slab with beveled lid, side cooling ribs, front LED.
function renderGlBrumeSvg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GL.iNet Brume Pocket Gateway">
      ${LED_GLOW_DEFS}

      <ellipse cx="134" cy="158" rx="92" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- RUBBER FEET -->
      <path d="M 56 128 C 58 133, 67 134, 70 130" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M 148 152 C 150 157, 159 158, 163 154" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round"/>

      <!-- SLEEK ANTENNA-LESS CHAMFERED METAL SLAB -->
      <g>
        <!-- Outer body -->
        <path d="M 42 96
                 C 42 86, 49 79, 60 75
                 L 118 57
                 C 129 54, 141 54, 153 58
                 L 218 78
                 C 228 81, 234 89, 234 99
                 L 234 114
                 C 234 123, 228 130, 218 134
                 L 174 150
                 C 163 154, 151 155, 139 151
                 L 56 127
                 C 46 124, 42 117, 42 108 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Chamfered top brushed-metal slab lid -->
        <path d="M 52 90
                 C 53 84, 59 80, 67 77
                 L 121 61
                 C 131 58, 141 58, 151 61
                 L 212 80
                 C 220 83, 224 87, 223 92
                 L 170 113
                 C 160 117, 150 117, 139 114
                 L 58 94
                 C 53 93, 52 91, 52 90 Z"
              fill="var(--accent-soft)" opacity="0.5" stroke="var(--accent)" stroke-width="1.3" stroke-linejoin="round"/>

        <!-- Subtle precision inner bevel line on lid -->
        <path d="M 67 89 L 126 70 C 133 68, 140 68, 147 70 L 204 87 L 164 103 C 157 106, 150 106, 142 104 Z"
              fill="none" stroke="var(--accent)" stroke-width="1" opacity="0.45" stroke-linejoin="round"/>

        <!-- Lower chamfer shading -->
        <path d="M 43 106
                 L 139 134
                 C 151 138, 163 137, 174 133
                 L 233 110
                 L 233 115
                 C 233 123, 227 130, 218 134
                 L 174 150
                 C 163 154, 151 155, 139 151
                 L 56 127
                 C 47 124, 43 116, 43 106 Z"
              fill="var(--surface-alt)" opacity="0.65"/>

        <!-- Front horizontal seam -->
        <path d="M 43 104 L 140 132 C 151 135, 162 135, 173 131"
              fill="none" stroke="var(--accent)" stroke-width="1.25" opacity="0.8"/>

        <!-- Slim centered front status LED bar -->
        <path d="M 84 117 L 108 124 C 110 124.6, 109.5 127.8, 107.3 127.2 L 83.3 120.2 C 81.4 119.6, 81.8 116.4, 84 117 Z"
              fill="${ledFill}" stroke="var(--accent)" stroke-width="1.1" ${ledGlow}/>

        <!-- Right side USB-A + microSD + recessed louver slots -->
        <g>
          <path d="M 183 112 L 226 95 L 228 100 L 228 119 L 183 137 Z"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.3" stroke-linejoin="round"/>
          <!-- USB Type-A port outline -->
          <path d="M 190 116 L 204 110.5 L 204 119.5 L 190 125 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="1.2" stroke-linejoin="round"/>
          <!-- MicroSD slot -->
          <line x1="210" y1="112" x2="221" y2="107.5" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
          <!-- Recessed cooling fins -->
          <line x1="210" y1="118" x2="222" y2="113" stroke="var(--accent)" stroke-width="1.15" stroke-linecap="round" opacity="0.65"/>
        </g>
      </g>
    </svg>
  `;
}

// Cudy TR3000 (AX3000) — sleek squared-off pocket slab with diagonal front-half ribbed lid,
// 2 flat-top rectangular folding side antennas, side louvered vent grille, and iconic "V" front LED.
function renderCudyTr3000Svg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Cudy TR3000 Travel Router">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="134" cy="168" rx="94" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- BACK-LEFT FLAT-TOP RECTANGULAR FOLDING ANTENNA -->
      <g>
        <path d="M 38 42 C 38 38, 41 35, 45 33 L 58 24 C 62 22, 66 24, 66 28 L 66 105 C 66 109, 63 112, 58 113 L 45 113 C 40 112, 38 109, 38 104 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <path d="M 44 43 C 44 40, 46 37, 49 35 L 61 27 C 64 25, 66 26, 66 29 L 66 104 C 66 108, 63 111, 58 111 L 48 111 C 45 110, 44 108, 44 104 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.75" stroke-linejoin="round"/>
      </g>

      <!-- MAIN CUDY TR3000 SQUARED-OFF SLAB BODY (3/4 isometric matching TR3000-AR photo) -->
      <g>
        <!-- Outer chassis silhouette -->
        <path d="M 42 93
                 C 42 88, 45 84, 51 81
                 L 111 49
                 C 118 45, 127 45, 134 49
                 L 223 99
                 C 229 102, 232 106, 232 112
                 L 232 128
                 C 232 133, 229 137, 223 140
                 L 164 171
                 C 157 175, 148 175, 141 171
                 L 50 121
                 C 44 118, 42 114, 42 109 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Top flat lid deck -->
        <path d="M 46 92
                 C 44 89, 46 86, 51 83
                 L 112 50
                 C 118 47, 126 47, 132 50
                 L 221 100
                 C 226 103, 227 107, 222 110
                 L 163 142
                 C 156 146, 148 146, 141 142
                 L 49 95 Z"
              fill="var(--accent-soft)" opacity="0.42" stroke="var(--accent)" stroke-width="1.25" stroke-linejoin="round"/>

        <!-- Signature Cudy TR3000 diagonal ribbed grooves across the front-left half of top deck -->
        <g stroke="var(--accent)" stroke-width="1.25" stroke-linecap="round" opacity="0.7">
          <line x1="76" y1="71" x2="90" y2="71"/>
          <line x1="68" y1="75" x2="98" y2="75"/>
          <line x1="60" y1="79" x2="106" y2="79"/>
          <line x1="52" y1="83" x2="114" y2="83"/>
          <line x1="47" y1="87" x2="122" y2="87"/>
          <line x1="48" y1="91" x2="130" y2="91"/>
          <line x1="55" y1="95" x2="138" y2="95"/>
          <line x1="63" y1="99" x2="146" y2="99"/>
          <line x1="71" y1="103" x2="154" y2="103"/>
          <line x1="79" y1="107" x2="162" y2="107"/>
          <line x1="87" y1="111" x2="170" y2="111"/>
          <line x1="95" y1="115" x2="178" y2="115"/>
          <line x1="103" y1="119" x2="186" y2="119"/>
          <line x1="111" y1="123" x2="194" y2="123"/>
          <line x1="119" y1="127" x2="190" y2="127"/>
          <line x1="127" y1="131" x2="182" y2="131"/>
          <line x1="135" y1="135" x2="174" y2="135"/>
          <line x1="143" y1="139" x2="166" y2="139"/>
        </g>

        <!-- Lower front & right side walls shading -->
        <path d="M 43 93
                 L 142 143
                 C 148 146, 156 146, 163 142
                 L 231 107
                 L 231 128
                 C 231 133, 228 137, 223 140
                 L 164 171
                 C 157 175, 148 175, 141 171
                 L 50 121
                 C 45 118, 43 114, 43 109 Z"
              fill="var(--surface-alt)" opacity="0.65"/>

        <!-- Front & right edge ridge line -->
        <path d="M 43 93 L 142 143 C 148 146, 156 146, 163 142 L 231 107"
              fill="none" stroke="var(--accent)" stroke-width="1.3" opacity="0.85"/>

        <!-- SIGNATURE CUDY "V" SHAPED SPLIT GLOWING LED ON FRONT WALL -->
        <g stroke="${ledFill}" stroke-linecap="round" ${ledGlow}>
          <!-- Longer left downward stroke of V -->
          <line x1="87" y1="125" x2="93.5" y2="135.5" stroke-width="2.1"/>
          <!-- Shorter thicker right upward stroke of V -->
          <line x1="96.5" y1="136.5" x2="101.5" y2="134" stroke-width="2.7"/>
        </g>

        <!-- Right side dual-row diagonal cooling vent louvers -->
        <g stroke="var(--accent)" stroke-width="1.45" stroke-linecap="round" opacity="0.76">
          <line x1="186" y1="142" x2="195" y2="147"/>
          <line x1="194" y1="138" x2="203" y2="143"/>
          <line x1="202" y1="134" x2="211" y2="139"/>
          <line x1="210" y1="130" x2="219" y2="135"/>
          <line x1="218" y1="126" x2="227" y2="131"/>
          <line x1="186" y1="149" x2="195" y2="154"/>
          <line x1="194" y1="145" x2="203" y2="150"/>
          <line x1="202" y1="141" x2="211" y2="146"/>
          <line x1="210" y1="137" x2="219" y2="142"/>
          <line x1="218" y1="133" x2="227" y2="138"/>
        </g>
      </g>

      <!-- FRONT-RIGHT FLAT-TOP RECTANGULAR FOLDING ANTENNA (hero foreground) -->
      <g>
        <path d="M 157 98 C 157 94, 160 91, 164 89 L 179 80 C 183 78, 187 80, 187 84 L 187 161 C 187 165, 184 168, 180 170 L 166 177 C 161 178, 157 175, 157 170 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>
        <path d="M 164 99 C 164 96, 166 93, 170 91 L 183 83 C 185 82, 187 83, 187 86 L 187 160 C 187 164, 184 167, 180 169 L 169 175 C 166 176, 164 174, 164 170 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85" stroke-linejoin="round"/>
      </g>
    </svg>
  `;
}

// OpenWrt One — clean extruded-aluminum rectangular box with longitudinal top grooves,
// 3 slender tapered rear whip antennas, 4 faceplate corner screws, USB-A, 3 LEDs, USB-C, and "one" badge.
function renderOpenWrtOneSvg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  const wifiLed = status.apUp ? 'var(--led-up, #a1ec38)' : 'var(--text-light)';
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="OpenWrt One Router">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="132" cy="166" rx="100" ry="11" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- 3 SLENDER TAPERED WHIP ANTENNAS OUT THE BACK -->
      <g>
        <!-- Left rear antenna (slight outward tilt) -->
        <path d="M 80 18 C 80 14, 84.5 14, 85 18 L 93 90 L 84 90 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85" stroke-linejoin="round"/>
        <!-- Center rear antenna (straight vertical) -->
        <path d="M 129.5 16 C 129.5 12, 134.5 12, 134.5 16 L 136.5 90 L 127.5 90 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85" stroke-linejoin="round"/>
        <!-- Right rear antenna (slight outward tilt) -->
        <path d="M 179 18 C 179.5 14, 184 14, 184 18 L 180 90 L 171 90 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85" stroke-linejoin="round"/>
      </g>

      <!-- EXTRUDED ALUMINUM BOX CHASSIS (clean elevated front perspective matching photo) -->
      <g>
        <!-- Top trapezoidal face -->
        <path d="M 56 89 L 208 89 L 228 124 L 36 124 Z"
              fill="var(--accent-soft)" opacity="0.52" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>

        <!-- Longitudinal extrusion grooves running front-to-back across top deck -->
        <g stroke="var(--accent)" stroke-width="1.05" stroke-linecap="round" opacity="0.55">
          <!-- Left groove bank -->
          <line x1="63" y1="90" x2="46" y2="123"/>
          <line x1="70" y1="90" x2="55" y2="123"/>
          <line x1="77" y1="90" x2="64" y2="123"/>
          <line x1="84" y1="90" x2="73" y2="123"/>
          <line x1="91" y1="90" x2="82" y2="123"/>
          <line x1="98" y1="90" x2="91" y2="123"/>
          <line x1="105" y1="90" x2="100" y2="123"/>
          <line x1="112" y1="90" x2="109" y2="123"/>
          <!-- Right groove bank -->
          <line x1="152" y1="90" x2="155" y2="123"/>
          <line x1="159" y1="90" x2="164" y2="123"/>
          <line x1="166" y1="90" x2="173" y2="123"/>
          <line x1="173" y1="90" x2="182" y2="123"/>
          <line x1="180" y1="90" x2="191" y2="123"/>
          <line x1="187" y1="90" x2="200" y2="123"/>
          <line x1="194" y1="90" x2="209" y2="123"/>
          <line x1="201" y1="90" x2="218" y2="123"/>
        </g>

        <!-- Flat rectangular front aluminum faceplate -->
        <rect x="36" y="124" width="192" height="39" rx="2"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>
        <rect x="38" y="149" width="188" height="13" fill="var(--surface-alt)" opacity="0.5"/>

        <!-- 4 corner faceplate hex screws -->
        <g fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.1">
          <circle cx="42" cy="130" r="2.1"/>
          <circle cx="222" cy="130" r="2.1"/>
          <circle cx="42" cy="157" r="2.1"/>
          <circle cx="222" cy="157" r="2.1"/>
        </g>

        <!-- Front-left USB-A port -->
        <rect x="57" y="146" width="18" height="7" rx="1.2"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.35"/>
        <line x1="59" y1="149" x2="73" y2="149" stroke="var(--accent)" stroke-width="1.4" opacity="0.75"/>

        <!-- 3 pinhole status LEDs -->
        <circle cx="88" cy="150.5" r="2.2" fill="${ledFill}" stroke="var(--accent)" stroke-width="0.9" ${ledGlow}/>
        <circle cx="97" cy="150.5" r="2.0" fill="${wifiLed}" stroke="var(--accent)" stroke-width="0.9"/>
        <circle cx="106" cy="150.5" r="2.0" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="0.9"/>

        <!-- Center USB-C console port + round user button -->
        <rect x="122" y="148.5" width="12" height="4.4" rx="2.2"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.25"/>
        <circle cx="144" cy="150.5" r="2.8" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.25"/>

        <!-- Signature "one" badge in top-right of faceplate -->
        <g transform="translate(174, 138)">
          <text x="0" y="0" fill="var(--accent)" font-family="var(--font-sans)" font-size="11.5" font-weight="800" letter-spacing="0.6">one</text>
          <line x1="-1" y1="3.2" x2="23" y2="3.2" stroke="var(--accent)" stroke-width="1.25" stroke-linecap="round" opacity="0.85"/>
        </g>
      </g>
    </svg>
  `;
}

// Banana Pi Router Board (BPI-R3 / BPI-R4 / BPI-RV2) — wide isometric bare router SBC PCB
// with 4-port gang RJ45 + 2 single RJ45 jacks, DC barrel jack, power daughterboard, M.2 slot,
// SoC + switch ICs, rear microSD/USB ports, and back-right GPIO pin header.
function renderBananaPiSvg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  const linkLed = status.apUp ? 'var(--led-up, #a1ec38)' : 'var(--text-light)';
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Banana Pi OpenWrt Router Board">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="132" cy="160" rx="108" ry="13" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- WIDE ISOMETRIC BANANA PI ROUTER PCB -->
      <g>
        <!-- PCB thickness edge -->
        <path d="M 18 99 L 68 159 L 244 103 L 244 108 L 68 164 L 18 104 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.8" stroke-linejoin="round"/>

        <!-- Main PCB top surface -->
        <path d="M 18 96 L 176 56 L 244 98 L 68 158 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Subtle PCB solder-mask highlight -->
        <path d="M 27 96 L 175 60 L 234 97 L 70 151 Z"
              fill="var(--accent-soft)" opacity="0.48"/>

        <!-- Corner mounting holes -->
        <circle cx="68" cy="147" r="2.6" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.2"/>
        <circle cx="174" cy="63" r="2.3" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.1"/>

        <!-- BACK-RIGHT VERTICAL GPIO PIN HEADER -->
        <g>
          <path d="M 176 62 L 208 82 L 204 86 L 172 66 Z"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.3" stroke-linejoin="round"/>
          <g stroke="var(--accent)" stroke-width="1.15" stroke-linecap="round" opacity="0.85">
            <line x1="178" y1="64" x2="178" y2="56"/>
            <line x1="183" y1="67" x2="183" y2="59"/>
            <line x1="188" y1="70" x2="188" y2="62"/>
            <line x1="193" y1="73" x2="193" y2="65"/>
            <line x1="198" y1="76" x2="198" y2="68"/>
            <line x1="203" y1="79" x2="203" y2="71"/>
          </g>
        </g>

        <!-- BACK-LEFT PORTS: microSD slot + USB-C + USB-A -->
        <path d="M 42 86 L 58 82 L 66 88 L 50 92 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.25" stroke-linejoin="round"/>
        <path d="M 76 77 L 89 74 L 94 78 L 81 81 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M 98 70 L 114 66 L 122 72 L 106 76 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>

        <!-- M.2 / PCIe CONNECTOR & MAIN SoC + SWITCH CHIPS -->
        <!-- M.2 header -->
        <path d="M 98 83 L 106 80 L 120 93 L 112 96 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4" stroke-linejoin="round"/>
        <!-- Main SoC package -->
        <path d="M 137 83 L 156 77 L 171 87 L 152 93 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>
        <!-- Network Switch IC -->
        <path d="M 164 96 L 182 90 L 195 99 L 177 105 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>

        <!-- FRONT-LEFT POWER DAUGHTERBOARD + CAPACITOR + DC BARREL JACK -->
        <path d="M 70 105 L 75 103 L 108 134 L 103 136 L 103 122 L 70 91 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
        <!-- Cylinder cap -->
        <ellipse cx="76" cy="120" rx="5.5" ry="3.2" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.25"/>
        <path d="M 70.5 120 L 70.5 128 C 70.5 130.5, 81.5 130.5, 81.5 128 L 81.5 120"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.25"/>
        <!-- DC barrel power jack (front-left corner) -->
        <path d="M 62 139 L 74 135 L 84 143 L 84 155 L 72 159 L 62 151 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round"/>
        <circle cx="77.5" cy="150" r="2.7" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.1"/>

        <!-- 2 INDIVIDUAL METAL RJ45 JACKS (WAN / 2.5G) -->
        <!-- Single RJ45 #1 -->
        <g>
          <path d="M 106 122 L 126 116 L 138 125 L 138 140 L 118 146 L 106 137 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="1.75" stroke-linejoin="round"/>
          <path d="M 106 122 L 118 131 L 138 125" fill="none" stroke="var(--accent)" stroke-width="1.2"/>
          <path d="M 121 133 L 134 129 L 134 139 L 121 143 Z" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1"/>
          <circle cx="133" cy="130.5" r="1.4" fill="${ledFill}" ${ledGlow}/>
        </g>

        <!-- Single RJ45 #2 -->
        <g>
          <path d="M 138 112 L 158 106 L 170 115 L 170 130 L 150 136 L 138 127 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="1.75" stroke-linejoin="round"/>
          <path d="M 138 112 L 150 121 L 170 115" fill="none" stroke="var(--accent)" stroke-width="1.2"/>
          <path d="M 153 123 L 166 119 L 166 129 L 153 133 Z" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1"/>
          <circle cx="165" cy="120.5" r="1.4" fill="${linkLed}"/>
        </g>

        <!-- 4-PORT GANG-SHIELDED RJ45 SWITCH BLOCK (far front-right) -->
        <g>
          <path d="M 164 103 L 234 81 L 246 90 L 246 105 L 176 127 L 164 118 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85" stroke-linejoin="round"/>
          <path d="M 164 103 L 176 112 L 246 90" fill="none" stroke="var(--accent)" stroke-width="1.25"/>
          <!-- 4 individual port cavities -->
          <path d="M 179 114 L 192 110 L 192 120 L 179 124 Z" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1"/>
          <path d="M 196 108.5 L 209 104.5 L 209 114.5 L 196 118.5 Z" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1"/>
          <path d="M 213 103 L 226 99 L 226 109 L 213 113 Z" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1"/>
          <path d="M 230 97.5 L 243 93.5 L 243 103.5 L 230 107.5 Z" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1"/>
        </g>

        <!-- On-board status LED -->
        <circle cx="96" cy="144" r="2.6" fill="${ledFill}" stroke="var(--accent)" stroke-width="0.95" ${ledGlow}/>
      </g>
    </svg>
  `;
}

// Raspberry Pi 4 / 5 running OpenWrt — crisp RaspAP-style top-down CAD blueprint:
// 40-pin GPIO header, 4 ringed mounting holes, Wi-Fi RF can, RAM + Broadcom SoC + RP1 ICs,
// overhanging dual USB 2.0 / USB 3.0 / Gigabit Ethernet metal blocks, USB-C + dual micro-HDMI,
// dual CSI/DSI + PCIe ribbon headers, and glowing PWR/STAT LED.
function renderRaspberryPiSvg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  const actLed = status.apUp ? 'var(--led-up, #a1ec38)' : 'var(--text-light)';
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Raspberry Pi OpenWrt Router">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="132" cy="175" rx="96" ry="8" fill="var(--accent-soft)" opacity="0.7"/>

      <!-- MAIN ROUNDED PCB SUBSTRATE -->
      <rect x="28" y="24" width="194" height="136" rx="10"
            fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1"/>
      <rect x="33" y="29" width="184" height="126" rx="7"
            fill="var(--accent-soft)" opacity="0.4"/>

      <!-- 4 ICONIC RINGED MOUNTING HOLES (2 left, 2 inset left of USB/ETH jacks) -->
      <g>
        <circle cx="38" cy="34" r="5.5" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>
        <circle cx="38" cy="34" r="2.7" fill="var(--bg, var(--surface-alt))" stroke="var(--accent)" stroke-width="1"/>

        <circle cx="168" cy="34" r="5.5" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>
        <circle cx="168" cy="34" r="2.7" fill="var(--bg, var(--surface-alt))" stroke="var(--accent)" stroke-width="1"/>

        <circle cx="38" cy="150" r="5.5" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>
        <circle cx="38" cy="150" r="2.7" fill="var(--bg, var(--surface-alt))" stroke="var(--accent)" stroke-width="1"/>

        <circle cx="168" cy="150" r="5.5" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>
        <circle cx="168" cy="150" r="2.7" fill="var(--bg, var(--surface-alt))" stroke="var(--accent)" stroke-width="1"/>
      </g>

      <!-- 40-PIN (2x20) GPIO HEADER ALONG TOP EDGE -->
      <g>
        <rect x="48" y="28" width="112" height="13" rx="1.8"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.5"/>
        <g fill="var(--accent)" opacity="0.82">
          <!-- Row 1 (20 pins) -->
          <circle cx="53.5" cy="32" r="1.25"/><circle cx="59" cy="32" r="1.25"/><circle cx="64.5" cy="32" r="1.25"/><circle cx="70" cy="32" r="1.25"/><circle cx="75.5" cy="32" r="1.25"/>
          <circle cx="81" cy="32" r="1.25"/><circle cx="86.5" cy="32" r="1.25"/><circle cx="92" cy="32" r="1.25"/><circle cx="97.5" cy="32" r="1.25"/><circle cx="103" cy="32" r="1.25"/>
          <circle cx="108.5" cy="32" r="1.25"/><circle cx="114" cy="32" r="1.25"/><circle cx="119.5" cy="32" r="1.25"/><circle cx="125" cy="32" r="1.25"/><circle cx="130.5" cy="32" r="1.25"/>
          <circle cx="136" cy="32" r="1.25"/><circle cx="141.5" cy="32" r="1.25"/><circle cx="147" cy="32" r="1.25"/><circle cx="152.5" cy="32" r="1.25"/><circle cx="158" cy="32" r="1.25"/>
          <!-- Row 2 (20 pins) -->
          <circle cx="53.5" cy="37" r="1.25"/><circle cx="59" cy="37" r="1.25"/><circle cx="64.5" cy="37" r="1.25"/><circle cx="70" cy="37" r="1.25"/><circle cx="75.5" cy="37" r="1.25"/>
          <circle cx="81" cy="37" r="1.25"/><circle cx="86.5" cy="37" r="1.25"/><circle cx="92" cy="37" r="1.25"/><circle cx="97.5" cy="37" r="1.25"/><circle cx="103" cy="37" r="1.25"/>
          <circle cx="108.5" cy="37" r="1.25"/><circle cx="114" cy="37" r="1.25"/><circle cx="119.5" cy="37" r="1.25"/><circle cx="125" cy="37" r="1.25"/><circle cx="130.5" cy="37" r="1.25"/>
          <circle cx="136" cy="37" r="1.25"/><circle cx="141.5" cy="37" r="1.25"/><circle cx="147" cy="37" r="1.25"/><circle cx="152.5" cy="37" r="1.25"/><circle cx="158" cy="37" r="1.25"/>
        </g>
      </g>

      <!-- TOP-LEFT WI-FI / BT RF METAL SHIELD CAN -->
      <rect x="44" y="47" width="25" height="29" rx="2"
            fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>
      <rect x="47" y="50" width="19" height="23" rx="1"
            fill="var(--surface-alt)" fill-opacity="0.55" stroke="var(--accent)" stroke-width="0.9" stroke-opacity="0.5"/>

      <!-- LEFT EDGE PCIe FFC CONNECTOR + POWER BUTTON + PMIC -->
      <rect x="31" y="79" width="8" height="24" rx="1.2"
            fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.3"/>
      <line x1="35" y1="81" x2="35" y2="101" stroke="var(--accent)" stroke-width="1.1" opacity="0.7"/>
      <!-- Power switch button -->
      <rect x="29" y="109" width="7" height="9" rx="1.2"
            fill="var(--surface)" stroke="var(--accent)" stroke-width="1.3"/>
      <!-- PMIC IC -->
      <rect x="45" y="114" width="17" height="17" rx="1.5"
            fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.3"/>

      <!-- UPPER-CENTER LPDDR4X RAM PACKAGE -->
      <rect x="86" y="54" width="34" height="24" rx="2"
            fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.6"/>
      <line x1="90" y1="59" x2="116" y2="59" stroke="var(--accent)" stroke-width="0.9" opacity="0.45"/>

      <!-- HERO CENTER BROADCOM BCM2712 SoC METAL HEATSPREADER -->
      <g>
        <rect x="84" y="85" width="38" height="38" rx="3"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.9"/>
        <rect x="88" y="89" width="30" height="30" rx="1.5"
              fill="var(--accent-soft)" opacity="0.55" stroke="var(--accent)" stroke-width="1"/>
        <line x1="88" y1="93" x2="118" y2="93" stroke="var(--accent)" stroke-width="0.9" opacity="0.55"/>
        <line x1="88" y1="115" x2="118" y2="115" stroke="var(--accent)" stroke-width="0.9" opacity="0.55"/>
      </g>

      <!-- RIGHT-CENTER RP1 I/O CONTROLLER IC + DIAGONAL ETH PHY IC -->
      <rect x="148" y="62" width="27" height="27" rx="2"
            fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.55"/>
      <rect x="152" y="66" width="19" height="19" rx="1"
            fill="none" stroke="var(--accent)" stroke-width="0.85" opacity="0.45"/>
      <!-- Rotated Ethernet PHY chip -->
      <rect x="167" y="96" width="14" height="14" rx="1.2" transform="rotate(45 174 103)"
            fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.3"/>

      <!-- DUAL VERTICAL CSI/DSI CAM/DISP RIBBON CONNECTORS + 4-PIN PoE HEADER -->
      <g fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.25">
        <rect x="136" y="122" width="7" height="34" rx="1.2"/>
        <rect x="150" y="122" width="7" height="34" rx="1.2"/>
        <!-- 4-pin PoE header -->
        <rect x="164" y="127" width="10" height="10" rx="1.2"/>
      </g>
      <g fill="var(--accent)" opacity="0.75">
        <circle cx="167" cy="130" r="1.1"/><circle cx="171" cy="130" r="1.1"/>
        <circle cx="167" cy="134" r="1.1"/><circle cx="171" cy="134" r="1.1"/>
      </g>

      <!-- BOTTOM EDGE PORTS: USB-C POWER + DUAL MICRO-HDMI -->
      <g fill="var(--surface)" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round">
        <!-- USB-C power jack -->
        <rect x="44" y="146" width="21" height="17" rx="2"/>
        <!-- Micro-HDMI 0 -->
        <rect x="81" y="148" width="15" height="15" rx="1.5"/>
        <!-- Micro-HDMI 1 -->
        <rect x="110" y="148" width="15" height="15" rx="1.5"/>
      </g>
      <!-- Subtle micro-HDMI / USB-C inner tabs -->
      <g stroke="var(--accent)" stroke-width="1" opacity="0.6">
        <line x1="49" y1="158" x2="60" y2="158"/>
        <line x1="85" y1="158" x2="92" y2="158"/>
        <line x1="114" y1="158" x2="121" y2="158"/>
      </g>

      <!-- RIGHT EDGE: 3 OVERHANGING METAL JACKS (USB 2.0, USB 3.0, GIGABIT ETHERNET) -->
      <!-- Dual-stack USB 2.0 -->
      <g>
        <rect x="190" y="30" width="42" height="33" rx="2"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85"/>
        <path d="M 229 38 L 216 41 L 229 44" fill="none" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
        <path d="M 229 50 L 216 53 L 229 56" fill="none" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
        <line x1="194" y1="30" x2="194" y2="63" stroke="var(--accent)" stroke-width="1" opacity="0.45"/>
      </g>

      <!-- Dual-stack USB 3.0 -->
      <g>
        <rect x="190" y="73" width="42" height="33" rx="2"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.85"/>
        <path d="M 229 81 L 216 84 L 229 87" fill="none" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
        <path d="M 229 93 L 216 96 L 229 99" fill="none" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
        <line x1="194" y1="73" x2="194" y2="106" stroke="var(--accent)" stroke-width="1" opacity="0.45"/>
      </g>

      <!-- Gigabit Ethernet RJ45 metal jack (bottom-right, slightly wider) -->
      <g>
        <rect x="182" y="116" width="50" height="41" rx="2"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.95"/>
        <rect x="186" y="120" width="42" height="33" rx="1"
              fill="var(--surface-alt)" fill-opacity="0.45" stroke="var(--accent)" stroke-width="0.95" stroke-opacity="0.5"/>
      </g>

      <!-- GLOWING STAT / PWR LEDs NEAR BOTTOM-LEFT EDGE -->
      <circle cx="34" cy="133" r="2.8" fill="${ledFill}" stroke="var(--accent)" stroke-width="1" ${ledGlow}/>
      <circle cx="42" cy="133" r="2.2" fill="${actLed}" stroke="var(--accent)" stroke-width="0.9"/>
    </svg>
  `;
}

// Generic OpenWrt Router — homage to the legendary Cisco / Linksys WRT54G(S):
// twin tall tapered whip antennas, stackable 4-corner notched feet, center top vent grid,
// iconic curved front collar bumper, Cisco SES button, and row of front status LEDs.
function renderGenericRouterSvg(status) {
  const { ledFill, ledGlow } = ledMeta(status);
  const wifiLed = status.apUp ? 'var(--led-up, #a1ec38)' : 'var(--text-light)';
  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="OpenWrt Router (Classic WRT54G)">
      ${LED_GLOW_DEFS}

      <!-- Soft ground shadow -->
      <ellipse cx="132" cy="171" rx="100" ry="12" fill="var(--accent-soft)" opacity="0.75"/>

      <!-- TWIN TALL TAPERED WHIP ANTENNAS (rear-left & rear-right) -->
      <g>
        <!-- Left rear antenna -->
        <path d="M 92 14 C 92 10.5, 97 10.5, 97.5 14 L 101 66 L 105 90 L 93 92 L 94 66 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 94 68 L 101.5 67 L 105 90 L 93 92 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4" stroke-linejoin="round"/>

        <!-- Right rear antenna -->
        <path d="M 218 22 C 218 18.5, 223 18.5, 223.5 22 L 224 76 L 228 103 L 214 103 L 218 76 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M 218 78 L 224.5 78 L 228 103 L 214 103 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4" stroke-linejoin="round"/>
      </g>

      <!-- STACKABLE CORNER FEET (iconic WRT54G chunky legs) -->
      <g>
        <!-- Rear-right leg -->
        <path d="M 216 116 L 235 113 L 235 138 L 227 143 L 214 140 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <!-- Front-left leg -->
        <path d="M 32 142 L 54 146 L 54 155 C 50 158, 37 157, 32 153 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <!-- Front-right leg -->
        <path d="M 176 154 L 201 148 L 201 168 L 194 171 L 176 168 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
      </g>

      <!-- MAIN WRT54G BODY: REAR CHASSIS + ICONIC FRONT COLLAR -->
      <g>
        <!-- Rear dark chassis block (curved rear crown + notched rear corners) -->
        <path d="M 42 120
                 L 72 95
                 C 76 91, 82 89, 89 88
                 C 118 85, 168 89, 206 99
                 L 228 106
                 C 234 108, 237 113, 236 120
                 L 229 135
                 L 198 154
                 L 42 128 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Rear top deck shading -->
        <path d="M 52 118 L 76 97 C 81 93, 87 91, 95 90 C 124 88, 168 92, 202 101 L 218 106 L 192 132 L 52 118 Z"
              fill="var(--surface-alt)" opacity="0.65"/>

        <!-- Rear-left & rear-right stacking notches -->
        <path d="M 73 95 C 79 93, 86 94, 89 97 C 86 100, 77 100, 70 98 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.2" opacity="0.8"/>
        <path d="M 207 105 C 213 103, 222 104, 226 108 C 221 111, 212 111, 206 108 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.2" opacity="0.8"/>

        <!-- Center top ventilation dot matrix (signature WRT54G hole grid) -->
        <g fill="var(--accent)" opacity="0.62">
          <circle cx="114" cy="96" r="1.25"/><circle cx="122" cy="97" r="1.25"/><circle cx="130" cy="98" r="1.25"/><circle cx="138" cy="99" r="1.25"/><circle cx="146" cy="100" r="1.25"/><circle cx="154" cy="101" r="1.25"/><circle cx="162" cy="102" r="1.25"/>
          <circle cx="109" cy="101" r="1.25"/><circle cx="117" cy="102" r="1.25"/><circle cx="125" cy="103" r="1.25"/><circle cx="133" cy="104" r="1.25"/><circle cx="141" cy="105" r="1.25"/><circle cx="149" cy="106" r="1.25"/><circle cx="157" cy="107" r="1.25"/>
          <circle cx="104" cy="106" r="1.25"/><circle cx="112" cy="107" r="1.25"/><circle cx="120" cy="108" r="1.25"/><circle cx="128" cy="109" r="1.25"/><circle cx="136" cy="110" r="1.25"/><circle cx="144" cy="111" r="1.25"/><circle cx="152" cy="112" r="1.25"/>
          <circle cx="99" cy="111" r="1.25"/><circle cx="107" cy="112" r="1.25"/><circle cx="115" cy="113" r="1.25"/><circle cx="123" cy="114" r="1.25"/><circle cx="131" cy="115" r="1.25"/><circle cx="139" cy="116" r="1.25"/><circle cx="147" cy="117" r="1.25"/>
        </g>

        <!-- ICONIC CURVED FRONT BUMPER / FACEPLATE COLLAR (Linksys two-tone front wrap) -->
        <path d="M 30 128
                 C 30 122, 34 119, 41 119
                 L 72 117
                 L 174 129
                 L 196 131
                 C 202 132, 205 137, 205 144
                 L 204 157
                 C 203 162, 198 165, 191 165
                 C 141 163, 84 156, 35 146
                 C 30 144, 28 140, 29 134 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Front collar top highlight band (accent tint evoking classic blue top bezel) -->
        <path d="M 34 123
                 L 72 118
                 L 174 130
                 L 195 133
                 C 200 134, 202 137, 201 141
                 C 151 139, 92 132, 36 125 Z"
              fill="var(--accent-soft)" opacity="0.75" stroke="var(--accent)" stroke-width="1.2" stroke-linejoin="round"/>

        <!-- Front-right & front-left top stacking notches on collar -->
        <path d="M 176 133 C 182 132, 190 133, 194 136 C 189 138, 181 138, 175 136 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.15" opacity="0.8"/>

        <!-- Recessed dark front instrument & LED faceplate panel -->
        <path d="M 35 130
                 C 82 137, 134 143, 186 146
                 L 185 161
                 C 134 158, 82 152, 35 143 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>

        <!-- Left dark LED bezel divider & right badge divider -->
        <line x1="104" y1="140" x2="103" y2="154" stroke="var(--accent)" stroke-width="1.1" opacity="0.7"/>
        <line x1="138" y1="143" x2="137" y2="158" stroke="var(--accent)" stroke-width="1.1" opacity="0.7"/>

        <!-- Classic Cisco SES circular glowing button on front-left -->
        <circle cx="51" cy="139.5" r="3.4" fill="${ledFill}" stroke="var(--accent)" stroke-width="1.15" ${ledGlow}/>

        <!-- Iconic row of WRT54G status LEDs (Power, DMZ, WLAN, 1-2-3-4, Internet) -->
        <g stroke="var(--accent)" stroke-width="0.85">
          <circle cx="62" cy="142.2" r="1.7" fill="${ledFill}" ${ledGlow}/>
          <circle cx="69" cy="143.3" r="1.6" fill="${wifiLed}"/>
          <circle cx="76" cy="144.3" r="1.6" fill="${wifiLed}"/>
          <circle cx="83" cy="145.3" r="1.5" fill="var(--accent-soft)"/>
          <circle cx="89" cy="146.1" r="1.5" fill="var(--accent-soft)"/>
          <circle cx="95" cy="146.9" r="1.6" fill="${ledFill}"/>
        </g>

        <!-- Small WRT badge pill inside center-right bezel -->
        <path d="M 111 146 L 131 148.5 L 130.5 153 L 110.5 150.5 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1" opacity="0.8"/>

        <!-- Right side chassis seam line -->
        <line x1="205" y1="146" x2="233" y2="122" stroke="var(--accent)" stroke-width="1.25" opacity="0.75"/>
      </g>
    </svg>
  `;
}

// Netgear R6220 / R6230 / R6120 (AC1200) — horizontal low-profile chassis with
// two tall slender vertical rear antennas, glossy top deck with centered 9-LED strip,
// and signature inward-sloping front skirt with geometric alternating triangle lattice.
function renderNetgearR6220Svg({ online, apUp }) {
  const ledFill = online ? 'var(--led-up, #a1ec38)' : apUp ? 'var(--led-warn, #ffbf00)' : 'var(--text-light)';
  const wifiLed = apUp ? 'var(--led-up, #a1ec38)' : 'var(--text-light)';
  const ledGlow = online ? 'filter="url(#pap-r6220-glow)"' : '';

  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Netgear R6220 (AC1200)">
      <defs>
        <filter id="pap-r6220-glow" x="-60%" y="-120%" width="220%" height="340%">
          <feGaussianBlur stdDeviation="2.4" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
        <pattern id="pap-r6220-tri" width="12" height="9" patternUnits="userSpaceOnUse">
          <polygon points="1.2,1.2 10.8,1.2 6,7.8" fill="none" stroke="var(--accent)" stroke-width="0.95" opacity="0.58"/>
          <polygon points="6,1.2 12,8.4 0,8.4" fill="none" stroke="var(--accent)" stroke-width="0.65" opacity="0.28"/>
        </pattern>
      </defs>

      <!-- Soft ground shadow -->
      <ellipse cx="132" cy="171" rx="92" ry="9.5" fill="var(--accent-soft)" opacity="0.72"/>

      <!-- TWO TALL SLENDER VERTICAL REAR ANTENNAS (inset from rear corners, slightly tapered) -->
      <g>
        <!-- Left antenna -->
        <path d="M 67 21
                 C 67 17.5, 70.5 17.5, 71.2 21
                 L 75.5 98
                 L 65.5 98 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <line x1="69.6" y1="24" x2="71.2" y2="92" stroke="var(--accent)" stroke-width="1" opacity="0.6"/>
        <!-- Left antenna base hinge collar -->
        <rect x="64" y="92" width="13" height="8" rx="2.5"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>

        <!-- Right antenna -->
        <path d="M 192.8 21
                 C 193.5 17.5, 197 17.5, 197 21
                 L 198.5 98
                 L 188.5 98 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
        <line x1="194.4" y1="24" x2="192.8" y2="92" stroke="var(--accent)" stroke-width="1" opacity="0.6"/>
        <!-- Right antenna base hinge collar -->
        <rect x="187" y="92" width="13" height="8" rx="2.5"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5"/>
      </g>

      <!-- MAIN HORIZONTAL NETGEAR R6220 CHASSIS -->
      <g>
        <!-- Signature inward-sloping lower front apron / skirt -->
        <path d="M 33 135
                 L 231 135
                 L 221 160
                 C 219.5 163.5, 216 165.5, 211 165.5
                 L 53 165.5
                 C 48 165.5, 44.5 163.5, 43 160 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Geometric alternating triangle lattice across the sloped front apron -->
        <path d="M 39 138
                 L 225 138
                 L 217 159
                 C 216 161, 213.5 162, 210 162
                 L 54 162
                 C 50.5 162, 48 161, 47 159 Z"
              fill="url(#pap-r6220-tri)"/>

        <!-- Flat glossy horizontal top deck (perspective trapezoid with rounded corners) -->
        <path d="M 55 95
                 L 209 95
                 C 214.5 95, 218.5 97.5, 220.5 102.5
                 L 231.5 130.5
                 C 233 134.2, 230.5 137.5, 225.5 137.5
                 L 38.5 137.5
                 C 33.5 137.5, 31 134.2, 32.5 130.5
                 L 43.5 102.5
                 C 45.5 97.5, 49.5 95, 55 95 Z"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.1" stroke-linejoin="round"/>

        <!-- Subtle glossy bevel sheen across upper top deck -->
        <path d="M 57 98.5 L 207 98.5 C 211 98.5, 214 100.5, 215.5 104 L 222.5 121 L 41.5 121 L 48.5 104 C 50 100.5, 53 98.5, 57 98.5 Z"
              fill="var(--accent-soft)" opacity="0.42"/>

        <!-- Centered subtle NETGEAR badge bar on top deck -->
        <line x1="110" y1="113" x2="154" y2="113" stroke="var(--accent)" stroke-width="1.65" stroke-linecap="round" opacity="0.72"/>

        <!-- Signature horizontal strip of 9 status LEDs (Power, Internet, Wi-Fi, LAN 1-4, USB, WPS) -->
        <g stroke="var(--accent)" stroke-width="0.7">
          <circle cx="88"  cy="124.5" r="2.1" fill="${ledFill}" ${ledGlow}/>
          <circle cx="99"  cy="124.5" r="2.0" fill="${ledFill}" ${ledGlow}/>
          <circle cx="110" cy="124.5" r="2.0" fill="${wifiLed}"/>
          <circle cx="121" cy="124.5" r="1.9" fill="${wifiLed}"/>
          <circle cx="132" cy="124.5" r="1.9" fill="var(--accent-soft)"/>
          <circle cx="143" cy="124.5" r="1.9" fill="var(--accent-soft)"/>
          <circle cx="154" cy="124.5" r="1.9" fill="var(--accent-soft)"/>
          <circle cx="165" cy="124.5" r="1.9" fill="var(--accent-soft)"/>
          <circle cx="176" cy="124.5" r="2.0" fill="${wifiLed}"/>
        </g>

        <!-- Crisp front lip crease line separating glossy deck from triangle-vent apron -->
        <line x1="36" y1="137.5" x2="228" y2="137.5" stroke="var(--accent)" stroke-width="1.4" opacity="0.85"/>
      </g>
    </svg>
  `;
}

// Raspberry Pi 5 Custom Travel Build — compact matte-black case with hexagonal honeycomb top grille
// revealing the internal M.2 PCIe Wi-Fi 6E card, dual side-mounted brass SMA external V-antennas,
// and a curved braided USB Gigabit Ethernet NIC dongle emerging from the rear port.
function renderRaspberryPi5Svg({ online, apUp }) {
  const ledFill = online ? 'var(--led-up, #a1ec38)' : apUp ? 'var(--led-warn, #ffbf00)' : 'var(--text-light)';
  const ledGlow = online ? 'filter="url(#pap-rpi5-glow)"' : '';

  return `
    <svg viewBox="0 0 264 192" width="218" height="158" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Raspberry Pi 5 Travel Router">
      <defs>
        <filter id="pap-rpi5-glow" x="-60%" y="-120%" width="220%" height="340%">
          <feGaussianBlur stdDeviation="2.4" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
        <!-- Hexagonal honeycomb top vent mesh pattern -->
        <pattern id="pap-rpi5-hex" width="12" height="10.4" patternUnits="userSpaceOnUse">
          <polygon points="6,0.6 11.2,3.4 11.2,7.2 6,10 0.8,7.2 0.8,3.4"
                   fill="none" stroke="var(--accent)" stroke-width="1.05" opacity="0.72"/>
        </pattern>
      </defs>

      <!-- Soft ground shadow under case & dongle -->
      <ellipse cx="122" cy="175" rx="64" ry="9.5" fill="var(--accent-soft)" opacity="0.7"/>
      <ellipse cx="42" cy="100" rx="20" ry="5.5" fill="var(--accent-soft)" opacity="0.45"/>

      <!-- CURVED BRAIDED USB-A GIGABIT ETHERNET NIC DONGLE (top-left, matching custom Pi 5 build) -->
      <g>
        <!-- Braided pigtail cable arc from top USB plug to Ethernet adapter -->
        <path d="M 115 68 C 115 35, 86 27, 65 44 L 54 55"
              fill="none" stroke="var(--accent)" stroke-width="3.6" stroke-linecap="round"/>
        <path d="M 115 68 C 115 35, 86 27, 65 44 L 54 55"
              fill="none" stroke="var(--surface-alt)" stroke-width="1.3" stroke-dasharray="2.5 2.5" stroke-linecap="round" opacity="0.8"/>

        <!-- USB-A plug seated in top/rear port -->
        <rect x="108" y="65" width="14" height="12" rx="2"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.7"/>
        <line x1="111.5" y1="70" x2="118.5" y2="70" stroke="var(--accent)" stroke-width="1.1" opacity="0.6"/>

        <!-- Compact aluminum USB Gigabit Ethernet NIC body (angled left) -->
        <g transform="translate(44, 74) rotate(32)">
          <!-- Strain relief boot -->
          <rect x="-4" y="-23" width="8" height="6" rx="1.5"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4"/>
          <!-- Dongle housing -->
          <rect x="-12.5" y="-17" width="25" height="38" rx="4.5"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="2"/>
          <!-- Metallic top highlight -->
          <rect x="-9" y="-13" width="18" height="30" rx="2.5"
                fill="var(--accent-soft)" opacity="0.45"/>
          <!-- RJ45 link indicator dot -->
          <circle cx="0" cy="13" r="2.1" fill="${ledFill}" stroke="var(--accent)" stroke-width="0.8" ${ledGlow}/>
        </g>
      </g>

      <!-- TWO SIDE-MOUNTED BRASS SMA CONNECTORS + TALL EXTERNAL V-ANTENNAS (right side) -->
      <g>
        <!-- Upper SMA bulkhead nut & barrel -->
        <rect x="148" y="119" width="11" height="7" rx="1.2"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.5"/>
        <line x1="153" y1="119" x2="153" y2="126" stroke="var(--accent)" stroke-width="1"/>

        <!-- Lower SMA bulkhead nut & barrel -->
        <rect x="148" y="146" width="11" height="7" rx="1.2"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.5"/>
        <line x1="153" y1="146" x2="153" y2="153" stroke="var(--accent)" stroke-width="1"/>

        <!-- REAR VERTICAL ANTENNA (straight upright from upper SMA) -->
        <path d="M 157 124
                 L 157 106
                 L 160 14
                 C 160.2 10.5, 164.2 10.5, 164.5 14
                 L 167.5 106
                 L 167.5 124
                 C 167.5 127, 157 127, 157 124 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.9" stroke-linejoin="round"/>
        <line x1="162.3" y1="18" x2="162.3" y2="102" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>
        <!-- Articulated knuckle joint -->
        <line x1="157.5" y1="106" x2="167" y2="106" stroke="var(--accent)" stroke-width="1.3"/>
        <line x1="157.5" y1="112" x2="167" y2="112" stroke="var(--accent)" stroke-width="1"/>

        <!-- FRONT ANGLED ANTENNA (swept out at ~42 deg from lower SMA, matching photo V-angle) -->
        <g>
          <!-- Vertical elbow collar at SMA -->
          <rect x="158" y="133" width="11" height="20" rx="2.5"
                fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.7"/>
          <!-- Angled whip/paddle arm -->
          <path d="M 160 131
                   L 236 44
                   C 238.5 41.2, 242 44.2, 239.6 47.4
                   L 168.5 139
                   C 166 142, 158 135, 160 131 Z"
                fill="var(--surface)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
          <line x1="166" y1="132" x2="236" y2="48" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>
        </g>
      </g>

      <!-- COMPACT RUBBER FEET UNDER CASE -->
      <path d="M 88 168 C 89 172.5, 95 173, 97 169" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M 133 168 C 134 172.5, 140 173, 142 169" fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round"/>

      <!-- MAIN MATTE-BLACK RASPBERRY PI 5 COMPACT ENCLOSURE (taller portrait proportion matching real case) -->
      <g>
        <!-- Main enclosure body -->
        <rect x="80" y="75" width="70" height="94" rx="4.5"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="2.2"/>

        <!-- Subtle bottom front lip bevel -->
        <path d="M 80 160 L 150 160 L 150 165.5 C 150 167.5, 148.5 169, 146.5 169 L 83.5 169 C 81.5 169, 80 167.5, 80 165.5 Z"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.4"/>

        <!-- Subtle top lid bezel sheen -->
        <rect x="84" y="79" width="62" height="77" rx="2.5"
              fill="var(--accent-soft)" opacity="0.28"/>

        <!-- Recessed dark cutout showing internal M.2 PCIe Wi-Fi 6E card beneath honeycomb mesh -->
        <rect x="90" y="88" width="50" height="58" rx="6"
              fill="var(--surface-alt)" stroke="var(--accent)" stroke-width="1.35"/>

        <!-- Internal M.2 MT7922 Wi-Fi 6E PCB + shielded RF module visible through the hex grille -->
        <rect x="103" y="102" width="24" height="30" rx="2"
              fill="var(--surface)" stroke="var(--accent)" stroke-width="1.15" opacity="0.82"/>
        <circle cx="108.5" cy="108" r="1.4" fill="var(--accent)" opacity="0.6"/>
        <circle cx="121.5" cy="108" r="1.4" fill="var(--accent)" opacity="0.6"/>
        <line x1="107.5" y1="117" x2="122.5" y2="117" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>
        <line x1="107.5" y1="122" x2="119.5" y2="122" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>
        <line x1="107.5" y1="127" x2="121.5" y2="127" stroke="var(--accent)" stroke-width="1" opacity="0.55"/>

        <!-- Hexagonal honeycomb ventilation grille overlay -->
        <rect x="90" y="88" width="50" height="58" rx="6"
              fill="url(#pap-rpi5-hex)"/>

        <!-- Subtle power/status LED on front bezel lip -->
        <circle cx="93" cy="164.5" r="2.2" fill="${ledFill}" stroke="var(--accent)" stroke-width="0.9" ${ledGlow}/>
        <rect x="101" y="163.2" width="15" height="2.6" rx="1.2" fill="var(--accent)" opacity="0.55"/>
      </g>
    </svg>
  `;
}

export function identifyDeviceProfile(board) {
  const key = `${board?.boardName || ''} ${board?.model || ''}`.toLowerCase();
  if (key.includes('mt3000') || key.includes('beryl-ax') || key.includes('beryl ax')) return 'gl-mt3000';
  if (key.includes('axt1800') || key.includes('ax1800') || key.includes('slate-ax') || key.includes('slate ax')) return 'gl-axt1800';
  if (key.includes('mt6000') || key.includes('flint 2') || key.includes('flint-2') || key.includes('flint2')) return 'gl-mt6000';
  if (key.includes('mt2500') || key.includes('brume')) return 'gl-brume';
  if (key.includes('a1300') || key.includes('ar750s') || key.includes('mt1300') || key.includes('slate')) return 'gl-slate-classic';
  if (key.includes('beryl')) return 'gl-mt3000';
  if (key.includes('tr3000') || key.includes('cudy')) return 'cudy-tr3000';
  if (key.includes('r6220') || key.includes('r6230') || key.includes('r6120') || (key.includes('netgear') && key.includes('ac1200'))) return 'netgear-r6220';
  if (key.includes('openwrt,one') || key.includes('openwrt_one') || key.includes('openwrt one')) return 'openwrt-one';
  if (key.includes('bananapi') || key.includes('banana pi') || key.includes('bpi-r') || key.includes('bpi_r') || key.includes('bpi-rv')) return 'banana-pi';
  if (key.includes('raspberrypi,5') || key.includes('raspberry pi 5')) return 'raspberry-pi-5';
  if (key.includes('raspberrypi') || key.includes('raspberry pi')) return 'raspberry-pi';
  return 'generic';
}

export function renderDeviceIllustration(board, status) {
  switch (identifyDeviceProfile(board)) {
    case 'gl-mt3000':        return renderGlMt3000Svg(status);
    case 'gl-axt1800':       return renderGlAxt1800Svg(status);
    case 'gl-mt6000':        return renderGlMt6000Svg(status);
    case 'gl-brume':         return renderGlBrumeSvg(status);
    case 'gl-slate-classic': return renderGlSlateClassicSvg(status);
    case 'cudy-tr3000':      return renderCudyTr3000Svg(status);
    case 'netgear-r6220':    return renderNetgearR6220Svg(status);
    case 'openwrt-one':      return renderOpenWrtOneSvg(status);
    case 'banana-pi':        return renderBananaPiSvg(status);
    case 'raspberry-pi-5':   return renderRaspberryPi5Svg(status);
    case 'raspberry-pi':     return renderRaspberryPiSvg(status);
    default:                 return renderGenericRouterSvg(status);
  }
}
