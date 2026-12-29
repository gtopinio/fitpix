# image-compression Specification

## Purpose
Produces the best-looking result at or below a user's target size, and is honest when that is not possible.

## Requirements

### Requirement: Target size
The system SHALL let users set a target in KB or MB, where 1 MB is 1,000,000 bytes, and SHALL never mark a result Done if it is larger than its target.

#### Scenario: Reachable target
- **WHEN** a 25 MB JPEG has a 10 MB target that is reachable
- **THEN** the result is at most 10,000,000 bytes at the highest quality found
- **AND** its actual size is shown

#### Scenario: Invalid target
- **WHEN** the target is empty, zero, or negative
- **THEN** compression cannot start and the field explains why

### Requirement: No unnecessary recompression
The system SHALL keep the original image data when it already fits the target and no format change was requested.

#### Scenario: Already small enough
- **WHEN** a 2 MB image has a 10 MB target
- **THEN** the result is labelled as kept, with image data unchanged

### Requirement: Dimensions
The system SHALL preserve dimensions and aspect ratio unless the user opts in to resizing.

#### Scenario: Default compression
- **WHEN** resizing is not enabled
- **THEN** the result has the input's displayed width and height, including camera orientation

### Requirement: Unreachable target
The system SHALL mark an image Needs attention when the target cannot be met above the quality floor, show the smallest size reached, and offer converting to WebP, lowering the floor, or resizing.

#### Scenario: Very small target
- **WHEN** a large photo has a 20 KB target
- **THEN** no result is offered for download and the options are shown

#### Scenario: User accepts resizing
- **WHEN** the user enables resizing and retries
- **THEN** the aspect ratio is kept and the new dimensions are shown

### Requirement: Output format
The system SHALL offer Auto, JPEG, WebP, and PNG. Auto SHALL keep JPEG and WebP, convert AVIF to WebP, and optimize PNG losslessly before converting it to WebP when still over target.

#### Scenario: PNG cannot reach target losslessly
- **WHEN** Auto is selected and an optimized PNG is still over target
- **THEN** it is converted to WebP and the row states the conversion

#### Scenario: PNG explicitly requested
- **WHEN** PNG is selected and the target is unreachable
- **THEN** the image is marked Needs attention instead of being converted

### Requirement: Transparency
The system SHALL preserve transparency and SHALL require a user-chosen background color before converting a transparent image to JPEG.

#### Scenario: Transparent image to JPEG
- **WHEN** JPEG is selected for a transparent image with no background chosen
- **THEN** it is marked Needs attention and asks for a color

### Requirement: Metadata
The system SHALL keep metadata by default for JPEG to JPEG output, offer to remove it, and tell the user when metadata could not be kept.

#### Scenario: Removal requested
- **WHEN** metadata removal is on for a photo with location data
- **THEN** the result contains no location data and displays upright

#### Scenario: Format conversion
- **WHEN** a JPEG with metadata is converted to WebP
- **THEN** the row notes that metadata was removed

### Requirement: Honest quality wording
The system SHALL NOT describe lossy output as lossless or enlarge a result to reach the target.

#### Scenario: Target far above the achievable size
- **WHEN** the highest quality setting yields 6 MB for a 10 MB target
- **THEN** the 6 MB result is delivered as is
