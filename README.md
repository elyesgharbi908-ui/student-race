# Student Race

Live quiz race for online classes. Students open a link, type their name, and race to a target score. No accounts needed.

## Run on your computer
    npm install
    npm start
Open http://localhost:3000. (Only people on your network can join this way. Use the free hosting below for a real class.)

## Put it online for free (Render)
1. Create a free GitHub account and a new repository. Upload everything in this folder (package.json, server.js, public/).
2. Create a free account at render.com. Click New > Web Service and connect that repository.
3. Settings: Runtime Node, Build Command `npm install`, Start Command `npm start`, Instance type Free.
4. Click Deploy. After a few minutes you get an address like https://student-race.onrender.com. Open it, press "Create a game".

Free Render sites sleep after inactivity. Open the address 1 minute before class so it wakes up.

## In Microsoft Teams
Paste the student link in the meeting chat. Students click it and type their name.
To keep it inside Teams: in a channel or meeting click + > Website, and paste your site address.

## Notes
- Games live in the server's memory and are deleted after 8 hours or when the server restarts.
- The correct answer is never sent to students before they answer.
