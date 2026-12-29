# app-experience Specification

## Purpose
Provides a simple, private, accessible interface on desktop and mobile.

## Requirements

### Requirement: Global and individual settings
The system SHALL apply global settings to every image unless it has an override, mark overridden rows, and allow reset.

#### Scenario: Override
- **WHEN** one image is given its own target
- **THEN** it uses that target and is marked Custom

### Requirement: Selection
The system SHALL let users select all or none and apply a target to the selected images.

#### Scenario: Apply to selected
- **WHEN** two rows are selected and a target is applied
- **THEN** only those two receive it

### Requirement: Comparison preview
The system SHALL let users compare the original and compressed image.

#### Scenario: Opening preview
- **WHEN** the user opens a finished image
- **THEN** both versions can be viewed at the same scale with their sizes

### Requirement: Local processing
The system SHALL NOT transmit image content, filenames, or metadata off the device.

#### Scenario: Full workflow
- **WHEN** a user adds, compresses, and downloads images
- **THEN** no request leaves the app's own origin and none carries user data

### Requirement: Accessibility
The system SHALL be fully operable by keyboard and SHALL convey status in text, not color alone, meeting WCAG 2.2 AA.

#### Scenario: Keyboard only
- **WHEN** a user works without a pointer
- **THEN** they can add, compress, and download with visible focus

### Requirement: Responsive layout
The system SHALL be usable from 360 px width to desktop without horizontal scrolling.

#### Scenario: Phone
- **WHEN** viewed at 360 px
- **THEN** images appear as cards and primary actions stay reachable
