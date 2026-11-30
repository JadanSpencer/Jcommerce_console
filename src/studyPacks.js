// src/studyPacks.js
// Exam sprint packs: for a course with a final coming, the whole exam broken into
// topics you can finish in mandated study blocks. Each topic says how to study it
// (in order, with the exact files and past questions), what goes on the crib sheet,
// and ends with one very hard question that is marked here: you only "have" a topic
// once you can answer it. Answers were worked out and checked by hand and with code.
//
// Part types: num (a number; tol = how close counts), text (exact words, any of
// `accept`, case and spaces ignored), choice (one letter from `options`), atLeast
// (a self-marked score; passes at or above `min`).

const R = '~/Documents/rakshasa';   // where the course files live on this Mac

export const STUDY_PACKS = {
  'COMP 2190': {
    title: 'Net-Centric Computing',
    examMinutes: 120,
    // What the final looks like: the same shape every year 2022 to 2025
    blueprint: [
      ['Q1', 10, '10 multiple choice across the whole course'],
      ['Q2', 20, 'Delays, HTTP/caching, TCP seq/ACK numbers, CIDR forwarding table, DHCP/MAC/backoff/wireless, RSA key check or SYN flood'],
      ['Q3', 10, 'A web request packet by packet: DHCP, ARP, DNS, TCP handshake, HTTP (order, who sends, broadcast or unicast)'],
      ['Q4', 10, 'RSA by hand (factor n, Extended Euclid for d, expMod) and stateless firewall rules'],
    ],
    rules: [
      'One A4 crib sheet, handwritten, both sides, allowed. It must carry the Department of Computing stamp: get it stamped before exam day.',
      'Justify every answer. Extra wrong information loses marks, so be short and exact.',
      'Past papers are in ' + R + ': exam.pdf = 2025, exam (1) = 2024, exam (2) = 2023, exam (3)/(4) = 2022, midterms too.',
    ],
    modules: [
      {
        id: 'nc-delay', title: 'Foundations: delays, throughput, layering', blocks: 1, marks: 'Q1 + Q2a (about 5)',
        steps: [
          'Lecture 1 (VLE, Networking Fundamentals): circuit vs packet switching, store-and-forward, the 4 delays, throughput, the 5-layer stack vs OSI 7, encapsulation.',
          'VLE videos: "Delay, Loss, and Throughput" and "Protocol layering" at 1.5×.',
          'By hand: transmission = L/R, propagation = d/s. Why a 1,500-byte packet on 10 Mbps takes 1.2 ms. Throughput = the slowest link.',
          'Past papers: 2025 Q2a (ping 358 ms and jitter from Africa: distance and congestion, hurts calls and streaming), 2023 Q2a (submarine cable).',
          'Crib sheet: d = proc + queue + L/R + d/s; traffic intensity La/R; N packets over k links pipelined = N·L/R(bottleneck) + the rest of the path once.',
        ],
        question: {
          prompt: 'A sends to B through two routers: A —Link1— R1 —Link2— R2 —Link3— B. Link1: 10 Mbps, 2,000 km. Link2: 100 Mbps, 50 km. Link3: 1 Gbps, 10 km. Signals travel at 2×10⁸ m/s. Routers store-and-forward and take 0.2 ms to process each packet. Packets are 1,500 bytes.',
          parts: [
            { label: 'a) One packet. When it reaches R2, 4 other 1,500-byte packets are already queued ahead of it on Link3. Total time from A starting to send until B has the whole packet, in ms.', type: 'num', answer: 12.08, tol: .03, unit: 'ms' },
            { label: 'b) Now no other traffic. A sends a 1,050,000-byte file as 700 packets of 1,500 bytes, back to back. Time until B has the last packet, in ms.', type: 'num', answer: 850.83, tol: .6, unit: 'ms' },
            { label: 'c) In (a), which delay is by far the largest?', type: 'choice', options: ['A. Transmission', 'B. Propagation', 'C. Queuing', 'D. Processing'], answer: 'B' },
          ],
          solution: '(a) Link1: 12,000 bits / 10 Mbps = 1.2 ms + 2,000 km / 2×10⁸ = 10 ms. Link2: 0.12 + 0.25 ms. Link3: 0.012 + 0.05 ms. Processing 2 × 0.2 = 0.4 ms. Queue at R2: 4 × 12,000 / 1 Gbps = 0.048 ms. Total 12.08 ms. (b) Pipelined, the 10 Mbps link is the bottleneck: 700 × 1.2 ms = 840 ms for the last bit to leave A, then that last packet still crosses the path: 10 + 0.2 + 0.12 + 0.25 + 0.2 + 0.012 + 0.05 = 10.832 ms. Total 850.83 ms. (c) Propagation: 10.3 of the 12.08 ms.',
        },
      },
      {
        id: 'nc-app', title: 'Application layer: HTTP, caching, DNS', blocks: 1, marks: 'Q1 + Q2b + Q3 (about 6)',
        steps: [
          `Chapter 2 slides (${R}/Chapter_2_v9.0.pdf): the Web and HTTP (non-persistent vs persistent, RTT maths, request/response format, cookies, web caches/proxies, conditional GET, HTTP/2 and push), then DNS (hierarchy, iterative vs recursive, caching, record types A, NS, CNAME, MX). Skip email and video streaming unless time is left.`,
          'VLE videos: "HTTP" and "DNS".',
          'Tutorial 2, all of it (reading a raw GET and response is a favourite).',
          'Past papers: 2025 Q2b (campus proxy cache: cuts access-link queuing and propagation to the far server; risk: it sees or can tamper with traffic), 2024 Q2b (HTTP/2 push: objects in as little as 1 RTT after the request).',
          'Crib sheet: non-persistent = 2 RTT per object; persistent with pipelining = 2 RTT for the base + 1 RTT for all the rest; with p parallel connections = 2 RTT × ⌈n/p⌉ rounds.',
        ],
        question: {
          prompt: 'You click a link to a page whose base HTML file references 8 small images on the same server. Your local DNS resolver has nothing cached and resolves iteratively. RTTs: you ↔ resolver 4 ms; resolver ↔ root 30 ms; ↔ TLD 50 ms; ↔ authoritative 70 ms; you ↔ web server 40 ms. Transmission times are negligible; a TCP handshake costs 1 RTT before a request can go.',
          parts: [
            { label: 'a) Time spent on DNS before the browser can open a connection, in ms.', type: 'num', answer: 154, tol: .5, unit: 'ms' },
            { label: 'b) Total time (DNS included) with non-persistent HTTP and no parallel connections, in ms.', type: 'num', answer: 874, tol: .5, unit: 'ms' },
            { label: 'c) Total with persistent HTTP and pipelining, in ms.', type: 'num', answer: 274, tol: .5, unit: 'ms' },
            { label: 'd) Total with non-persistent HTTP and up to 5 parallel connections, in ms.', type: 'num', answer: 394, tol: .5, unit: 'ms' },
          ],
          solution: '(a) 4 + 30 + 50 + 70 = 154 ms. (b) Base: 2 RTT = 80 ms; each image needs its own handshake + request: 8 × 80 = 640. 154 + 80 + 640 = 874 ms. (c) Base 80 ms, then all 8 requests pipelined on the open connection: 1 RTT = 40. 154 + 120 = 274 ms. (d) Base 80 ms, then images in ⌈8/5⌉ = 2 rounds of 2 RTT = 160. 154 + 240 = 394 ms.',
        },
      },
      {
        id: 'nc-tcp', title: 'Transport layer: UDP, TCP sequence and ACK numbers', blocks: 2, marks: 'Q1 + Q2c (about 5)',
        steps: [
          `Chapter 3 slides (${R}/Chapter_3_v9.0.pdf): multiplexing and ports, UDP and the 1s-complement checksum, reliable transfer ideas (stop-and-wait, Go-Back-N, Selective Repeat), the TCP segment, sequence numbers are byte numbers, cumulative ACK = next byte expected, 3-way handshake (SYN, SYN-ACK, ACK), timeout from EstimatedRTT and DevRTT, flow control (rwnd), congestion control (slow start, AIMD).`,
          'VLE videos: "UDP", "TCP Segment Structure", "TCP Reliable Data Transfer", "TCP Flow Control", "TCP Connection Management".',
          'Tutorial 3 (ports, checksum, sequence-number limits) and Tutorial 4 (RTT estimation, flow control, rwnd).',
          'Past papers: 2025 Q2c, 2024 Q2c, 2023 Q2c. Same question every year with different numbers: drill it until it takes 2 minutes.',
          'Crib sheet: seq of a segment = first byte it carries; ACK = next byte expected (out-of-order data is buffered, ACK repeats); an ACK swaps the source and destination ports.',
        ],
        question: {
          prompt: 'Host B has received from Host A every byte up to and including byte 4,999. A then sends 4 segments back to back carrying 536, 1,460, 1,000 and 800 bytes. Source port 50123, destination port 443. Segment 2 is lost. Segments arrive at B in the order 3, 1, 4, and B sends an ACK for every segment it receives. B buffers out-of-order data.',
          parts: [
            { label: 'a) ACK number in the first ACK B sends.', type: 'num', answer: 5000, tol: 0 },
            { label: 'b) Destination port of that ACK.', type: 'num', answer: 50123, tol: 0 },
            { label: 'c) ACK number B sends when segment 4 arrives.', type: 'num', answer: 5536, tol: 0 },
            { label: 'd) Sequence number of the segment A retransmits.', type: 'num', answer: 5536, tol: 0 },
            { label: 'e) ACK number once the retransmission arrives.', type: 'num', answer: 8796, tol: 0 },
          ],
          solution: 'Segments start at 5000 (536 bytes), 5536 (1,460), 6996 (1,000), 7996 (800); the data ends at byte 8795. (a) Segment 3 arrives first but B still waits for byte 5000: ACK 5000. (b) ACKs go back to A, so the destination port is A\'s port 50123 (source 443). (c) After segment 1, B expects 5536; segment 4 doesn\'t fill the gap: duplicate ACK 5536. (d) A resends the lost segment 2: seq 5536. (e) Segments 3 and 4 were buffered, so the cumulative ACK jumps to 8796.',
        },
      },
      {
        id: 'nc-ip', title: 'Network layer: IPv4, CIDR, subnets, forwarding tables, NAT', blocks: 2, marks: 'Q1 + Q2a + Q2d (about 8)',
        steps: [
          `Chapter 4 slides (${R}/Chapter_4_v9.0.pdf): what is in a router (input ports, switching fabric, output queues, head-of-line blocking), the IPv4 datagram, fragmentation, CIDR a.b.c.d/x, subnets and masks, how many hosts (2^(32−x) − 2), longest-prefix match, DHCP (overview), NAT, IPv6 and tunnelling.`,
          'VLE videos: "IPv4 addressing", "Network Address Translation", "IPv6 Addressing", "What is in a router".',
          'Tutorial 5 (build a forwarding table from ranges; the home network behind NAT).',
          'Past papers: Q2d forwarding table in EVERY final (2025, 2024, 2023, 2022); 2024 Q2a (/27 home network: 30 usable addresses, so after 26 devices only 4 guests fit; fix with a /26 or a bigger range).',
          'Method for a forwarding table: write each prefix\'s range (e.g. /12 on 10.16 → 10.16.0.0 to 10.31.255.255), check the address against every entry, pick the LONGEST prefix that matches, default 0.0.0.0/0 only if nothing else does.',
          'Crib sheet: block sizes per prefix (/24 = 256, /23 = 512, /22 = 1024, /21 = 2048, /20 = 4096, /16 = 65,536); 2nd-octet steps for /9 to /15.',
        ],
        question: {
          prompt: 'A router\'s forwarding table: 10.16.0.0/12 → 0 · 140.0.0.0/8 → 1 · 140.192.0.0/10 → 2 · 140.200.0.0/13 → 3 · 200.45.128.0/22 → 4 · 200.45.140.0/23 → 5 · 0.0.0.0/0 → 6. Give the interface number for each address, then the two addressing questions.',
          parts: [
            { label: 'a) 10.31.255.1', type: 'num', answer: 0, tol: 0 },
            { label: 'b) 140.207.3.4', type: 'num', answer: 3, tol: 0 },
            { label: 'c) 140.191.0.1', type: 'num', answer: 1, tol: 0 },
            { label: 'd) 200.45.142.9', type: 'num', answer: 6, tol: 0 },
            { label: 'e) A LAN needs 70 hosts plus its router. What is the longest prefix length (/x) that fits?', type: 'num', answer: 25, tol: 0 },
            { label: 'f) 200.45.128.0/18 is split into equal /21 subnets. Broadcast address of the THIRD subnet?', type: 'text', accept: ['200.45.151.255'] },
          ],
          solution: '(a) /12 on 10.16 covers 10.16.0.0–10.31.255.255: interface 0. (b) 140.200.0.0/13 covers 140.200–140.207, the longest match: 3. (c) 140.192.0.0/10 covers 140.192–140.255, so 140.191 misses it; only 140.0.0.0/8 matches: 1. (d) /22 covers 200.45.128–131, /23 covers 140–141: 142 matches neither, default: 6. (e) 71 addresses + network + broadcast = 73 > 64, so you need 128: /25. (f) /21 = 2,048 addresses = 8 in the third octet. Subnets start at 128, 136, 144, so the third is 200.45.144.0/21 with broadcast 200.45.151.255.',
        },
      },
      {
        id: 'nc-link', title: 'Link layer and wireless: MAC, ARP, DHCP, Ethernet, CSMA, 802.11', blocks: 1, marks: 'Q1 + Q2e + Q3 (about 8)',
        steps: [
          `Chapter 6 slides (${R}/Chapter_6_v9.0.pdf): error detection (parity, checksum, CRC by long division), multiple access (TDMA, FDMA, slotted ALOHA, CSMA/CD with binary exponential backoff), MAC addresses and ARP (request broadcast, reply unicast), Ethernet frame, switches (self-learning, forwarding table) vs routers.`,
          `Chapter 7 slides (${R}/Chapter_7_v8.0.pdf): 802.11, why CSMA/CA not CD, the hidden terminal problem, RTS/CTS.`,
          'VLE videos: "Link layer addressing and ARP", "Ethernet", "L2 Switches", "Intro. to WiFi".',
          'Tutorial 6 (MAC and IP addresses at each hop: the IP pair stays end to end, the MAC pair changes every hop).',
          'Past papers: 2025 Q2e (fixed IP per MAC: wastes addresses, can\'t serve more machines than addresses; hidden terminal), 2024 Q2e (backoff in Ethernet CSMA/CD and 802.11; why both MAC and IP), 2025 Q3 (DHCP order and broadcast).',
          'Crib sheet: DHCP = Discover, Offer, Request, ACK, from 0.0.0.0 to 255.255.255.255; after the m-th collision K ∈ {0 … 2^m − 1}, wait K × 512 bit times.',
        ],
        question: {
          prompt: 'Link layer and wireless, under exam conditions.',
          parts: [
            { label: 'a) The four DHCP messages in order, as one word of their first letters.', type: 'text', accept: ['dora'] },
            { label: 'b) On 100 Mbps Ethernet, the longest an adapter can wait after its 5th collision in a row, in microseconds.', type: 'num', answer: 158.72, tol: .05, unit: 'µs' },
            { label: 'c) CRC remainder R when D = 101110 and generator G = 1001 (3 bits).', type: 'text', accept: ['011'] },
            { label: 'd) An ARP reply is sent…', type: 'choice', options: ['A. to the broadcast MAC address', 'B. unicast to the MAC of the host that asked', 'C. to the router only', 'D. to the DNS resolver'], answer: 'B' },
            { label: 'e) 802.11\'s answer to the hidden terminal problem:', type: 'choice', options: ['A. CSMA/CD collision detection', 'B. RTS/CTS reservation', 'C. Exponential backoff alone', 'D. Higher transmit power'], answer: 'B' },
          ],
          solution: '(a) Discover, Offer, Request, ACK: DORA. (b) After the 5th collision K is up to 2⁵ − 1 = 31: 31 × 512 bits / 100 Mbps = 158.72 µs. (c) Append 3 zeros: 101110000 ÷ 1001 (XOR long division) leaves 011. (d) The asker\'s MAC is in the request, so the reply is unicast. (e) RTS/CTS: the AP\'s CTS is heard by everyone, including the hidden station, which then stays quiet.',
        },
      },
      {
        id: 'nc-life', title: 'A web request, packet by packet (Question 3)', blocks: 1, marks: 'Q3 (10)',
        steps: [
          `Chapter 6, the last section "A day in the life of a web request" (${R}/Chapter_6_v9.0.pdf): every protocol from switching on the laptop to the page arriving.`,
          'Recall Assignment 0 / Assignment 1 (Wireshark): ARP, DNS, TCP and HTTP as you saw them in captures.',
          'Do 2024 Q3 (order the steps A–I) and 2025 Q3 (DHCP order, same subnet?, ARP broadcast/unicast) on paper, timed: 15 minutes each.',
          'Same subnet test: AND your IP with your mask and AND the target IP with the same mask. Equal: same subnet, ARP for the target. Different: ARP for the first-hop router and send it there.',
          'Crib sheet: DHCP → ARP (router) → DNS → TCP SYN, SYN-ACK, ACK → HTTP GET → HTTP response. Frame MAC = next hop; packet IP = final destination.',
        ],
        question: {
          prompt: 'A laptop plugs into a campus LAN (no IP yet, every cache empty) and the user opens a web page on a server several routers away. The DNS resolver is off the LAN, through the first-hop router. Steps, shuffled: A TCP SYN-ACK from the web server · B DHCP ACK · C DNS response with the server\'s IP · D ARP request (broadcast) for the router\'s MAC · E HTTP GET · F DHCP discover · G TCP SYN to the web server · H DHCP request · I ARP reply from the router · J DHCP offer · K DNS query · L TCP ACK completing the handshake · M HTTP response.',
          parts: [
            { label: 'a) All 13 letters in the order they happen (e.g. FJ…).', type: 'text', accept: ['FJHBDIKCGALEM'] },
            { label: 'b) Destination MAC address in the Ethernet frame carrying the DNS query:', type: 'choice', options: ['A. The DNS resolver\'s MAC', 'B. The first-hop router\'s MAC', 'C. FF:FF:FF:FF:FF:FF', 'D. The web server\'s MAC'], answer: 'B' },
            { label: 'c) Destination IP address of the DHCP discover.', type: 'text', accept: ['255.255.255.255'] },
            { label: 'd) Source IP address of the DHCP discover.', type: 'text', accept: ['0.0.0.0'] },
          ],
          solution: '(a) F J H B (get an address: DORA), D I (find the router\'s MAC), K C (DNS through the router), G A L (TCP handshake), E M (HTTP). FJHBDIKCGALEM. (b) The resolver is on another subnet, so the frame goes to the next hop, the router; the IP destination stays the resolver. (c) 255.255.255.255, broadcast, since it knows no server. (d) 0.0.0.0, because it has no address yet.',
        },
      },
      {
        id: 'nc-rsa', title: 'Cryptography: RSA by hand, Extended Euclid, expMod', blocks: 2, marks: 'Q2f + Q4a (about 11)',
        steps: [
          `Chapter 8 slides, first half (${R}/Chapter_8_v9.0.pdf): symmetric ciphers (Caesar, substitution, block ciphers, AES, CBC), public-key idea, RSA (pick p, q; n = pq; φ = (p−1)(q−1); e coprime with φ; d = e⁻¹ mod φ; c = mᵉ mod n; m = cᵈ mod n), why RSA is secure, session keys, Diffie-Hellman if covered.`,
          `Project 2 brief and ${R}/Cryptographic_Algo_Implementation.pdf: expMod by squaring, why e = 3, 17 or 257 (binary 11, 10001, 100000001: few 1-bits, so few multiplications).`,
          'VLE video: "Cryptography".',
          'Learn the Extended Euclidean table: the exam prints the algorithm (2024 page 8). Practise until finding d takes 5 minutes: 2024 Q4a (n = 1927, e = 17), then 2025 Q2f (are (437,17),(437,233) and (221,3),(221,11) key pairs?), 2023 Q2f ((77,7),(77,43)).',
          'A key pair is valid only if gcd(e, φ) = 1 AND e·d ≡ 1 (mod φ). Factor n by trying primes up to √n.',
          'Crib sheet: the Extended Euclid table layout, a worked example, the validity checks and primes up to 50.',
        ],
        question: {
          prompt: 'A user\'s RSA public key is n = 2773, e = 17. Do it all by hand first, then enter your answers.',
          parts: [
            { label: 'a) The smaller prime factor of n.', type: 'num', answer: 47, tol: 0 },
            { label: 'b) φ(n).', type: 'num', answer: 2668, tol: 0 },
            { label: 'c) The private exponent d (Extended Euclid).', type: 'num', answer: 157, tol: 0 },
            { label: 'd) Encrypt m = 920: c = ?', type: 'num', answer: 948, tol: 0 },
            { label: 'e) Are (221, 3) and (221, 11) a valid key pair?', type: 'choice', options: ['A. Yes: 3 × 11 = 33 and 221 = 13 × 17', 'B. No: φ(221) = 192 and gcd(3, 192) = 3, so 3 has no inverse', 'C. No: 221 is prime', 'D. Yes: any odd e works'], answer: 'B' },
            { label: 'f) Why use e = 17 or 257 rather than a random large e?', type: 'choice', options: ['A. They are harder to factor', 'B. They make d smaller', 'C. In binary they have only two 1-bits, so square-and-multiply needs the fewest multiplications', 'D. They are required by the RSA standard'], answer: 'C' },
          ],
          solution: '(a) Try primes up to √2773 ≈ 52.7: 2773 = 47 × 59. (b) φ = 46 × 58 = 2668. (c) Extended Euclid on (2668, 17): 2668 = 156·17 + 16; 17 = 1·16 + 1, so 1 = 17 − 16 = 17 − (2668 − 156·17) = 157·17 − 2668. d = 157 (check: 17 × 157 = 2669 = 2668 + 1). (d) 920¹⁷ mod 2773 by repeated squaring = 948 (and 948¹⁵⁷ mod 2773 gives 920 back). (e) 221 = 13 × 17, φ = 12 × 16 = 192; gcd(3, 192) = 3, so e = 3 is not allowed and no d works. (f) 17 = 10001₂ and 257 = 100000001₂: one squaring per bit and only one extra multiply, so encrypting and checking signatures is fast.',
        },
      },
      {
        id: 'nc-sec', title: 'Network security: firewalls, attacks, IPsec/VPN, authentication, malware', blocks: 1, marks: 'Q1 + Q2f + Q4b (about 8)',
        steps: [
          `Chapter 8 slides, second half (${R}/Chapter_8_v9.0.pdf): authentication protocols ap1.0 to ap5.0 (why nonces stop replay), message integrity (hash, MAC, digital signature, certificates and CAs), securing email (PGP idea), TLS, IPsec (AH vs ESP, transport vs tunnel mode, security associations), VPNs, firewalls (stateless packet filter, stateful, application gateway), IDS (signature vs anomaly).`,
          `${R}/Lecture7.2-Malware.pdf: virus, worm, trojan, ransomware, botnet, rootkit, spyware; how each spreads and is detected.`,
          'VLE videos: "Authentication", "Message Integrity and Certification Authorities", "IPSec and VPNs", "Firewalls and Intrusion Detection Systems", "Malware".',
          'Tutorials 7 and 8.',
          'Past papers: 2024 Q4b (rules for outbound SSH only from 196.3.0.0/21), 2025 Q4b (stateless firewall and DNS: possible. Allow outbound packets to destination port 53 and deny inbound packets from source port 53, because name servers always answer from 53), 2024 Q2f (SYN flood: a stateless filter can\'t tell a flood SYN from a real one).',
          'Writing rules: action, protocol, source IP, source port, destination IP, destination port, ACK flag. Outbound request: from inside, high port → port P. Response: from port P → inside, high port, ACK set. Then deny everything else.',
        ],
        question: {
          prompt: 'You run the firewall for 196.3.0.0/21 and must allow ONLY outbound HTTPS (TCP 443) and the replies to it.',
          parts: [
            { label: 'a) Which stateless rule pair is right (then deny all)?', type: 'choice', options: [
              'A. Allow TCP src 196.3.0.0/21 port >1023 → dst any port 443; allow TCP src any port 443 → dst 196.3.0.0/21 port >1023 with ACK set',
              'B. Allow TCP src any port 443 → dst 196.3.0.0/21 any port; allow TCP src 196.3.0.0/21 → dst any port 443',
              'C. Allow UDP src 196.3.0.0/21 → dst any port 443; allow UDP src any port 443 → dst 196.3.0.0/21',
              'D. Allow TCP src 196.3.0.0/21 port 443 → dst any port >1023; allow TCP src any port >1023 → dst 196.3.0.0/21 port 443 with SYN set'], answer: 'A' },
            { label: 'b) Can a stateless filter stop a SYN flood aimed at the web server it protects?', type: 'choice', options: ['A. Yes: drop all SYN packets', 'B. Yes: block port 80', 'C. No: flood SYNs look exactly like real ones to a rule, and it keeps no record of half-open connections', 'D. No: SYN floods use UDP'], answer: 'C' },
            { label: 'c) The last usable host address in 196.3.0.0/21.', type: 'text', accept: ['196.3.7.254'] },
            { label: 'd) Site-to-site VPN that encrypts AND hides internal IP addresses:', type: 'choice', options: ['A. AH in transport mode', 'B. ESP in transport mode', 'C. AH in tunnel mode', 'D. ESP in tunnel mode'], answer: 'D' },
            { label: 'e) The nonce in ap4.0 defends against…', type: 'choice', options: ['A. Eavesdropping', 'B. Playback (replay) attacks', 'C. IP spoofing only', 'D. Denial of service'], answer: 'B' },
          ],
          solution: '(a) Requests leave from a high client port to 443; replies come back from 443 to the high port with ACK set (a reply is never a fresh SYN), then default deny. B lets anything in from port 443, C is UDP, D has the ports backwards. (b) No: dropping all SYNs would block real users too, and only a stateful device or SYN cookies can spot half-open floods. (c) /21 = 196.3.0.0–196.3.7.255; broadcast .7.255, so the last host is 196.3.7.254. (d) ESP encrypts; tunnel mode wraps the whole original packet, inner IPs included. (e) A fresh nonce each time means a recorded reply is useless: no replay.',
        },
      },
      {
        id: 'nc-drill', title: 'Timed papers and the crib sheet', blocks: 2, marks: 'All 50',
        steps: [
          `Sit ${R}/exam.pdf (2025) in 2 hours with only your crib sheet. Mark it strictly against your notes and the topic solutions here.`,
          'Fix every lost mark: find the topic, redo its question.',
          `Sit ${R}/exam (1).pdf (2024) in 2 hours. For Q1 multiple choice, also skim the midterms (midterm*.pdf) for definitions you missed.`,
          `Copy ${R}/COMP2190-crib-sheet.pdf by hand, both sides, ★ lines first. It is built for reasoning about new scenarios (problem → mechanism → trade-off), not for tutorial answers. Add anything you keep getting wrong.`,
          'Get the crib sheet stamped by the Department of Computing (office hours or the department office) BEFORE exam day. Without the stamp it is not allowed in.',
        ],
        question: {
          prompt: 'Self-marked, strictly: no half marks you wouldn\'t get from the examiner. 35/50 is the bar to call this done (a safe pass with room for nerves).',
          parts: [
            { label: 'a) Your score on the 2025 paper, out of 50.', type: 'atLeast', min: 35 },
            { label: 'b) Your score on the 2024 paper, out of 50.', type: 'atLeast', min: 35 },
            { label: 'c) Crib sheet written and stamped? Type "stamped".', type: 'text', accept: ['stamped'] },
          ],
          solution: 'Under 35 on either paper: go back to the topics where you lost the most marks, redo their questions, and sit the 2023 paper (exam (2).pdf) next.',
        },
      },
    ],
  },
};

export const packFor = course => STUDY_PACKS[String(course?.code || '').toUpperCase().replace(/\s+/g, ' ').replace(/^([A-Z]+)\s?(\d+)$/, '$1 $2')] || null;

// Marking one part. Numbers: within tol. Text: letters and digits only, case ignored.
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9.]/g, '');
export function markPart(part, given) {
  const g = String(given ?? '').trim();
  if (!g) return false;
  if (part.type === 'num') { const n = Number(g.replace(/[, ]/g, '')); return Number.isFinite(n) && Math.abs(n - part.answer) <= (part.tol || 0); }
  if (part.type === 'atLeast') { const n = Number(g); return Number.isFinite(n) && n >= part.min && n <= 100; }
  if (part.type === 'choice') return g.trim().toUpperCase().charAt(0) === part.answer;
  if (part.type === 'text') return (part.accept || []).some(a => norm(a) === norm(g));
  return false;
}
