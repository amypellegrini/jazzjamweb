---
layout: markdown.njk
title: Privacy Policy
---

# Privacy Policy for Jazz Jam Studio

Last Updated: December 30, 2026

## Introduction

Welcome to Jazz Jam Studio. We respect your privacy and are committed to protecting your personal data. This privacy policy explains how we handle your information when you use our mobile application ("App") and website ("Website").

Jazz Jam Studio is the trading name of Vicente Saraco ("we", "us", or "our"), who is the data controller: the person responsible for the personal data described in this policy, except where it says another company is responsible, such as Paddle at checkout.

## Information We Collect

### Through the App

- **Local Storage Data**: The app stores your preferences, settings, and practice data locally on your device. This data never leaves your device and we cannot access it.
- **Crash Reporting via Sentry**: The app uses Sentry, a third-party error tracking service, to automatically collect crash reports and error data. This may include device information (device model, OS version), app state at the time of the error, and stack traces. No personally identifiable information is intentionally collected through Sentry.
- **In-App Purchases via RevenueCat**: When you make an in-app purchase (such as the Pro Unlock), the app uses RevenueCat, a third-party purchase-management service, to validate and manage your purchase. RevenueCat processes purchase receipts, an anonymous app user ID, and device data (such as platform, device model, and country) needed to verify entitlements and restore purchases. We use this data solely to grant and restore access to purchased features. We do not receive your payment card details — those are handled by the app store (Google Play or Apple App Store).

### Through the Website

- **Contact Information**: Email address when you sign up for our beta program or newsletter
- **Account Information**: If you create a jazzjam.app account, we collect the details described in "Accounts and Google Sign-In" below
- **Practice Sessions**: If you are signed in, the drills you practise on the website are recorded against your account, as described in "Practice Sessions" below
- **Lessons Read**: If you are signed in, the course lessons you have read on the website are recorded against your account, as described in "Lessons Read" below
- **Purchases**: If you buy something on the Website, the purchase is handled as described in "Purchases on the Website" below
- **Website Analytics via Plausible Analytics**: The website uses Plausible Analytics, a privacy-friendly analytics service. Plausible does not use cookies and no personally identifiable information is collected. It collects only aggregate data such as page views, referral sources, and browser/device type.

## Accounts and Google Sign-In

You can create an account on jazzjam.app with an email address and password, or by choosing "Continue with Google". Creating an account is optional.

### What We Collect

- **Email sign-up**: When you sign up with an email address, we collect your email address and a password. Your password is stored only in hashed form by our authentication provider — we never store it in plain text.
- **Continue with Google**: When you sign in with Google, we request only the basic scopes `openid`, `email`, and `profile`. Through them we receive your Google account's email address, your name, your profile picture, and a Google account identifier. We do not get access to your Gmail, contacts, Google Drive, or anything else in your Google account.

### Where It Is Stored

Your account data is stored with Supabase (Supabase Auth), our authentication provider.

### Practice Sessions

When you are signed in and finish a drill on the website, we record that practice session against your account: when you practised, which exercise, the key, the tempo, and how many repeats, and, when you answer it, how you rated your playing in the question asked after a drill of four or more repeats. We use these records only to show you your own progress through the course. Other students cannot see your practice sessions. Only we, as the operator of this site, and Supabase, which stores them for us, can access them. They are stored with Supabase in the same project as your account, and they are deleted together with your account. Nothing is recorded when you are not signed in.

### Lessons Read

When you are signed in and move on from a course lesson to the next one, or open the last lesson, we record against your account that you have read it: which lesson, and when. We use these records only to show you your own progress and to let you continue the course where you left off. Other students cannot see which lessons you have read. Only we, as the operator of this site, and Supabase, which stores these records for us, can access them. They are stored with Supabase in the same project as your account, and they are deleted together with your account. No lesson is recorded when you are not signed in.

### Cookies

When you sign in, jazzjam.app sets session cookies to keep you signed in. These cookies are HttpOnly and last up to 30 days from your most recent visit (they renew each time you return). While you complete "Continue with Google", a short-lived cookie (about 10 minutes) is also set, used only to finish that sign-in securely. When you create an account with your email from a page of the website, a cookie that lasts up to a day remembers that page, used only to bring you back to it once you confirm your email. We also set a cookie that holds a scrambled identifier for your account. The course pages read it so that the lessons you read are recorded for the right account, so it is not HttpOnly. It lasts as long as the session cookies and is removed when you sign out. The other cookies are strictly necessary for sign-in to work. None of these cookies are used for tracking or advertising.

### How We Use Account Data

We use your account data only to:

- Create and secure your account
- Sign you in and keep you signed in
- Send you account emails, such as sign-up confirmation and password reset, from accounts@jazzjam.app
- Keep a record of your practice sessions and the lessons you have read, and show you your progress through the course
- Link your account to purchases you make on the Website, as described in "Purchases on the Website" below

We do not sell your account data or share it for advertising. We do not use Google user data for anything other than providing your account and sign-in.

Our use of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

### Keeping and Deleting Your Account Data

We keep your account data for as long as your account exists, and your practice sessions and the record of the lessons you have read with it. You can ask us to delete your account and the data associated with it by emailing support@jazzjam.app.

## Purchases on the Website

The Website sells access to paid course content. Buying is optional, and you need a jazzjam.app account to buy. This section describes what happens to your data when you do. It does not apply to in-app purchases, which are described under "Through the App" above.

### Paddle Takes the Payment

Our order process is conducted by our online reseller Paddle.com ("Paddle"). Paddle is the merchant of record for every order placed on the Website: you buy from Paddle, and Paddle takes your payment.

At checkout, Paddle collects and processes your payment details, such as your card number, together with the other details it needs to complete the sale, work out tax, send your receipt, and prevent fraud, such as your email address and your country or billing address. If you buy a subscription, Paddle keeps your payment method so that it can charge each renewal until you cancel. Paddle handles this data under its own privacy policy and is responsible for it.

We never receive or store your card details.

### What We Hold About a Purchase

The Website uses RevenueCat, a purchase-management service, to keep track of what each account has bought. When you start a purchase, we pass RevenueCat your jazzjam.app account identifier and your account's email address, so that the purchase belongs to your account and Paddle can send your receipt to the right address.

After that, RevenueCat tells us about the purchase: what you bought, when, whether a subscription renewed, and whether it was refunded or cancelled, together with your account identifier. That record does not include your card details.

Each time you sign in, we also ask RevenueCat what your account has bought, so that a purchase is never missed. We ask again each time you open your account page while signed in, to show you your purchases as they are now. To do that we send it your jazzjam.app account identifier, whether or not you have bought anything, and nothing else about you.

### How We Use Purchase Data

We use purchase data only to:

- Give your account access to what you bought, and take that access away after a refund or when a subscription ends
- Show you your purchases on your account page
- Answer your questions about a purchase, and pass a refund request to Paddle
- Meet our legal and accounting obligations

We do not sell purchase data or share it for advertising.

## How We Use Your Information

### App Data

- All app settings and user preferences are stored locally on your device
- We do not collect, transmit, or store any personal data from the app on our servers, except for crash and error data collected by Sentry
- Crash and error data collected by Sentry is used solely to identify and fix bugs and improve app stability

### Website Data

We use your email address for:

- Sending you information about the beta program through MailerLite
- Providing access to beta releases through Google Play Store
- Communicating important updates about the app

### Account Data

If you have a jazzjam.app account, we use your account data only to provide your account and sign-in, and to record your practice sessions and the lessons you have read and show you your progress, as described in "Accounts and Google Sign-In" above.

## Third-Party Services

We use the following third-party services:

- **MailerLite**: Manages our email communications. When you provide your email, it will be processed according to MailerLite's privacy policy.
- **Google Play Store**: Handles beta testing distribution and manages app downloads. Your interaction with the Play Store is governed by Google's privacy policy.
- **Supabase**: Our authentication provider and database. Supabase Auth stores your jazzjam.app account data: your email address, your hashed password if you signed up with one, and, if you use Continue with Google, the name, profile picture, and Google account identifier we receive from Google. Supabase also stores your practice sessions and the lessons you have read, described in "Practice Sessions" and "Lessons Read" above. For purchases on the Website, it also stores what your account has access to, the product that gives it, and the date it ends, if there is one. To show your purchases on your account page, it stores the date a subscription renews too, and whether a purchase was cancelled or refunded or its last payment failed. For more details, see [Supabase's Privacy Policy](https://supabase.com/privacy).
- **Google Sign-In**: If you choose "Continue with Google", Google acts as the sign-in provider and shares with us only the basic account information described in "Accounts and Google Sign-In" above. Your use of your Google account is governed by [Google's Privacy Policy](https://policies.google.com/privacy).
- **Sentry**: Provides crash reporting and error tracking for the app. Sentry collects crash reports, device information (device model, OS version), and app state at the time of an error. This data is used to identify and fix bugs and improve app stability. No personally identifiable information is intentionally collected. For more details, see [Sentry's Privacy Policy](https://sentry.io/privacy/).
- **RevenueCat**: Manages in-app purchases and subscriptions for the app. RevenueCat collects purchase receipts, an anonymous app user ID, and device data used to validate purchases and restore entitlements. This data is used solely to deliver and restore the features you have purchased. RevenueCat also keeps track of purchases on the Website, for which it receives your jazzjam.app account identifier, your account's email address, and the record of the purchase, as described in "Purchases on the Website" above. For more details, see [RevenueCat's Privacy Policy](https://www.revenuecat.com/privacy/).
- **Paddle**: Our online reseller and the merchant of record for purchases on the Website. Paddle takes the payment and processes your payment details, your email address, and the billing and tax details it collects at checkout. We never receive or store your card details. For more details, see [Paddle's Privacy Policy](https://www.paddle.com/legal/privacy).
- **Plausible Analytics**: Provides privacy-friendly website analytics. Plausible does not use cookies, does not track users across sites, and does not collect personally identifiable information. All data is aggregated and no individual visitor profiles are created. For more details, see [Plausible's Privacy Policy](https://plausible.io/privacy).

## Data Storage and Security

- App data is stored locally on your device
- Website data (email addresses) is stored securely by our third-party providers (MailerLite and Google)
- Account data and practice sessions for jazzjam.app accounts, and the lessons you have read, are stored by Supabase, our authentication provider and database. Passwords are stored only in hashed form
- Payment details for purchases on the Website are held by Paddle, not by us. Records of those purchases are held by Paddle and RevenueCat, and what they give your account access to is stored by Supabase

## Your Rights

You have the right to:

- Unsubscribe from our email communications at any time
- Request deletion of your email address from our mailing list
- Request deletion of your jazzjam.app account and the data associated with it
- Manage your beta testing participation through Google Play Store
- Control app permissions through your device settings

### Your Rights Under the GDPR (EU/EEA Users)

If you are located in the European Union or European Economic Area, the General Data Protection Regulation (GDPR) grants you the following rights over your personal data:

- **Right of access**: request confirmation of whether we process your personal data and a copy of that data
- **Right to rectification**: request correction of inaccurate or incomplete personal data
- **Right to erasure ("right to be forgotten")**: request deletion of your personal data
- **Right to restrict or object to processing**: request that we limit or stop processing your personal data
- **Right to data portability**: request a copy of your data in a portable format

Because most app data is stored locally on your device, the personal data we can act on is limited to your email address (for website/beta communications), your jazzjam.app account data, practice sessions and the lessons you have read held with our authentication provider (if you have created an account), and purchase records held by our purchase providers (RevenueCat and, for purchases on the Website, Paddle). To exercise any of these rights, contact us at support@jazzjam.app and we will respond within the timeframes required by law.

## Children's Privacy

Our App and Website are not intended for children under 13 years of age. We do not knowingly collect personal information from children under 13.

## Changes to This Policy

We may update this privacy policy from time to time. We will notify you of any changes by posting the new policy on this page and updating the "Last Updated" date.

## Contact Us

For any questions about this privacy policy or our privacy practices, please contact Vicente Saraco, trading as Jazz Jam Studio, at support@jazzjam.app.

## App Permissions

The Jazz Jam Studio App requires the following permissions:

- Storage access (for saving settings locally)
- Internet access (for future updates)
- Audio settings access

You can manage these permissions through your device settings.
