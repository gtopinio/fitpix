# result-download Specification

## Purpose
Lets users save results individually or together under recognizable, non-colliding names.

## Requirements

### Requirement: Output names
The system SHALL name a compressed result `{original}_compressed.{ext}` using the actual output format, keep the original name for kept originals, and add numeric suffixes to prevent collisions regardless of letter case.

#### Scenario: Converted PNG
- **WHEN** `logo.png` is converted to WebP
- **THEN** the download is `logo_compressed.webp`

#### Scenario: Collision
- **WHEN** `a.jpg` and `A.jpg` are both compressed
- **THEN** the second name carries the suffix `-2`

### Requirement: Single download
The system SHALL let users download any finished result.

#### Scenario: Download one
- **WHEN** the user activates a finished row's download control
- **THEN** that file is saved

### Requirement: ZIP download
The system SHALL download all finished results as `compressed-images_YYYY-MM-DD_HHmm.zip` in local time, excluding unfinished images, and SHALL split very large sets into numbered parts where it cannot stream to disk.

#### Scenario: Mixed results
- **WHEN** 9 images are Done and 1 is Failed
- **THEN** the ZIP holds 9 files and the UI states 1 was excluded

#### Scenario: Large set without streaming support
- **WHEN** results exceed the part limit
- **THEN** each part is offered as `..._part-1.zip`, `..._part-2.zip`

#### Scenario: Save dialog cancelled
- **WHEN** the user cancels the save dialog
- **THEN** results remain and no error is shown

### Requirement: Summary
The system SHALL show total original size, total result size, and savings for finished images.

#### Scenario: After a batch
- **WHEN** the batch finishes
- **THEN** totals and percentage saved are shown
