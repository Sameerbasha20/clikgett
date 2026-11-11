'use strict';
// Create an admin account, or set a new password on an existing one. Interactive; the password
// is typed hidden and only its hash is stored. Run on the server:
//   sudo docker exec -it clikgett-backend node server/tools/admin_account.js
// The admin then logs in at the admin site and sets up an authenticator app on first login.
const readline = require('readline');
const path = require('path');
const pool = require(path.join(__dirname, '..', 'utils', 'db'));
const passwords = require(path.join(__dirname, '..', 'utils', 'password'));
const { ROLES } = require(path.join(__dirname, '..', 'utils', 'adminRoles'));

const q = (sql, params = []) => new Promise((resolve, reject) =>
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));

const tty = Boolean(process.stdin.isTTY);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
// Answers are queued line by line, so this works when typed and when piped.
const lines = [];
const waiting = [];
let closed = false;
rl.on('line', (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
rl.on('close', () => { closed = true; while (waiting.length) waiting.shift()(''); });
let muted = false;
const write = rl._writeToOutput ? rl._writeToOutput.bind(rl) : null;
if (write) rl._writeToOutput = (s) => { if (!muted) write(s); };
const next = () => new Promise((resolve) => (lines.length ? resolve(lines.shift()) : closed ? resolve('') : waiting.push(resolve)));
const ask = async (text) => { process.stdout.write(text); return String(await next()).trim(); };
// Typed characters are not echoed.
const askHidden = async (text) => {
    process.stdout.write(text);
    muted = true;
    const a = await next();
    muted = false;
    if (tty) process.stdout.write('\n');
    return String(a || '');
};

async function askPassword() {
    for (;;) {
        const p1 = await askHidden('New password (at least 10 characters): ');
        if (p1.length < 10) { console.log('Too short.'); continue; }
        const p2 = await askHidden('Type it again: ');
        if (p1 !== p2) { console.log('The two passwords are different. Try again.'); continue; }
        return p1;
    }
}

(async () => {
    const email = (await ask('Admin email: ')).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('That is not an email address');
    const [existing] = await q('SELECT AdminID, FirstName, Role, Status, AdminRole FROM AdminUsers WHERE LOWER(EmailID) = ?', [email]);

    if (existing) {
        if (Number(existing.Role) !== 1) throw new Error('That email belongs to a rider account, not an admin');
        console.log(`Found admin #${existing.AdminID} (${existing.FirstName}), role ${existing.AdminRole || 'super'}, ${Number(existing.Status) === 1 ? 'active' : 'switched off'}.`);
        if ((await ask('Set a new password for this admin? (yes/no): ')).toLowerCase() !== 'yes') { console.log('Nothing changed.'); return; }
        const password = await askPassword();
        await q('UPDATE AdminUsers SET Password = ?, Status = 1 WHERE AdminID = ?', [passwords.hash(password), existing.AdminID]);
        console.log(`Password updated for admin #${existing.AdminID}.`);
        // Same reset as the admin site's "reset 2FA": the next login sets up a new authenticator.
        if ((await ask('Also reset the authenticator app, so you set it up again on your own phone? (yes/no): ')).toLowerCase() === 'yes') {
            await q(`UPDATE AdminUsers SET TwoFactorEnabled = 0, TwoFactorSecret = NULL, TwoFactorRecoveryCodes = NULL,
                     TwoFactorFailedAttempts = 0, TwoFactorLockedUntil = NULL, TwoFactorLastUsedTimestamp = 0 WHERE AdminID = ?`, [existing.AdminID]);
            console.log('Authenticator reset: the next login shows a QR code to scan.');
        }
        console.log('Log in at the admin site.');
        return;
    }

    console.log('No admin with that email yet: creating one.');
    const name = await ask('Full name: ');
    if (!name) throw new Error('A name is needed');
    const mobile = await ask('Mobile number for SMS login codes (10 digits, or leave empty): ');
    if (mobile && !/^[6-9][0-9]{9}$/.test(mobile)) throw new Error('Mobile number must be 10 digits starting 6-9');
    console.log('Roles:');
    Object.entries(ROLES).forEach(([k, v]) => console.log(`  ${k.padEnd(11)} ${v.label}`));
    const role = (await ask('Role (default super): ')) || 'super';
    if (!ROLES[role]) throw new Error(`Unknown role "${role}"`);
    const password = await askPassword();
    const [first, ...rest] = name.split(/\s+/);
    const r = await q('INSERT INTO AdminUsers SET ?', [{
        FirstName: first, LastName: rest.join(' ') || 'NA', EmailID: email, MobileNumber: mobile || null,
        Password: passwords.hash(password), Role: 1, AdminRole: role, Status: 1, ProfilePic: 'NA',
    }]);
    console.log(`Created admin #${r.insertId} (${email}, ${role}). Log in at the admin site; the first login asks you to set up an authenticator app.`);
})().catch((err) => {
    console.error('Stopped:', err.message);
    process.exitCode = 1;
}).finally(() => { rl.close(); pool.end(() => process.exit()); });
