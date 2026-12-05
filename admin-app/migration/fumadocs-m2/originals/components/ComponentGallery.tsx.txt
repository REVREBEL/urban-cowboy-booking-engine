"use client";
import {
  LogoPill,
  Menu,
  MenuExpander,
  MenuHeader,
  MenuItem,
  MenuList,
  NavButton,
  SearchBar,
} from "./navbars";
import { PricingCard } from "./PricingCard";
import { Button, IconButton } from "./primitives/actions";
import { FeatureCard, FeatureCardGrid } from "./primitives/FeatureCards";
import {
  DropdownFormField,
  FormLabel,
  NormalFormField,
  TermsAcceptance,
} from "./primitives/FormFields";
import {
  Checkbox,
  FormField,
  Input,
  Radio,
  Select,
  Switch,
  Textarea,
} from "./primitives/forms";
import { Card, Container, Divider, Stack, Surface } from "./primitives/layout";
import { Avatar, Badge, Skeleton, Spinner } from "./primitives/status";
import { Code, Heading, Kbd, Link, Text } from "./primitives/typography";
import { BookingButton } from "./urban-cowboy/button";
import { BookingCard } from "./urban-cowboy/card";
import { BookingPill } from "./urban-cowboy/pill";

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mux-gallery-section">
      <div className="mux-section-label">COMPONENT REFERENCE</div>
      <h2>{title}</h2>
      <div className="mux-component-grid">{children}</div>
    </section>
  );
}
function Example({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <article className="mux-example">
      <h3>{title}</h3>
      <div className="mux-example-stage">{children}</div>
    </article>
  );
}

export function ComponentGallery() {
  return (
    <div className="ap mux-gallery-content">
      <main className="mux-gallery-main">
        <div id="overview" className="mux-gallery-hero">
          <div className="mux-section-label">DESIGN SYSTEM / COMPONENTS</div>
          <h1>Components, ready to build.</h1>
          <p>
            A visual inventory of the React components in this project. Each
            example renders the actual component source.
          </p>
          <div className="mux-hero-actions">
            <BookingButton tone="copper">Book your stay</BookingButton>
            <BookingButton variant="outline">Explore components</BookingButton>
          </div>
        </div>
        <Section id="actions" title="Actions">
          <Example title="Button variants">
            <div className="flex flex-wrap gap-3">
              <Button>Primary action</Button>
              <Button variant="amber">Amber action</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
              <IconButton aria-label="Add">+</IconButton>
            </div>
          </Example>
          <Example title="Booking buttons">
            <div className="flex flex-wrap gap-3">
              <BookingButton>Filled</BookingButton>
              <BookingButton variant="outline">Outline</BookingButton>
              <BookingButton variant="transparent">Transparent</BookingButton>
              <BookingButton tone="copper">Copper</BookingButton>
              <BookingButton tone="oxblood">Oxblood</BookingButton>
            </div>
          </Example>
          <Example title="Pills">
            <div className="flex flex-wrap gap-2">
              <BookingPill>Available</BookingPill>
              <BookingPill tone="copper">Best rate</BookingPill>
              <BookingPill tone="oxblood" variant="outline">
                Limited
              </BookingPill>
            </div>
          </Example>
        </Section>
        <Section id="forms" title="Forms">
          <Example title="Text inputs">
            <div className="grid gap-4">
              <NormalFormField
                id="gallery-email"
                label="Email address"
                placeholder="you@example.com"
                helperText="We'll only use this for your booking."
              />
              <NormalFormField
                id="gallery-error"
                label="Validation example"
                defaultValue="invalid"
                error="Enter a valid email address."
              />
            </div>
          </Example>
          <Example title="Select and terms">
            <div className="grid gap-4">
              <DropdownFormField
                id="gallery-room"
                label="Room type"
                options={[
                  { value: "cabin", label: "Cabin" },
                  { value: "chalet", label: "Chalet" },
                ]}
                placeholder="Choose a room"
              />
              <TermsAcceptance id="gallery-terms" />
            </div>
          </Example>
          <Example title="Input primitives">
            <div className="grid gap-3">
              <FormField label="Guest name">
                <Input placeholder="Full name" />
              </FormField>
              <FormField label="Notes">
                <Textarea placeholder="Anything we should know?" rows={3} />
              </FormField>
              <Select defaultValue="two">
                <option value="two">2 guests</option>
                <option value="four">4 guests</option>
              </Select>
              <Checkbox label="Include breakfast" defaultChecked />
              <Radio name="arrival" label="Morning arrival" defaultChecked />
              <Switch label="Pet-friendly room" />
            </div>
          </Example>
        </Section>
        <Section id="layout" title="Layout and surfaces">
          <Example title="Surfaces and cards">
            <div className="grid gap-3 sm:grid-cols-2">
              <Surface variant="subtle" radius="lg" bordered className="p-5">
                Subtle surface
              </Surface>
              <Surface variant="dark" radius="lg" className="p-5">
                Dark surface
              </Surface>
              <Card className="p-5">Card component</Card>
              <BookingCard>
                <h3 className="text-xl">Booking card</h3>
                <p>Composed content in a reusable card.</p>
              </BookingCard>
            </div>
          </Example>
          <Example title="Containers and stacks">
            <Container>
              <Stack gap="3">
                <div className="p-3 bg-[#f4f6f4]">Stack item one</div>
                <div className="p-3 bg-[#f4f6f4]">Stack item two</div>
              </Stack>
            </Container>
            <Divider />
            <Text size="sm">Divider and container primitives.</Text>
          </Example>
          <Example title="Feature cards">
            <FeatureCardGrid columns={2}>
              <FeatureCard title="Mountain views" icon={<span>✦</span>}>
                Rooms framed by the Catskills.
              </FeatureCard>
              <FeatureCard title="Simple comforts" icon={<span>◈</span>}>
                Thoughtful details for a restful stay.
              </FeatureCard>
            </FeatureCardGrid>
          </Example>
        </Section>
        <Section id="typography" title="Typography">
          <Example title="Type scale">
            <div className="grid gap-3">
              <Heading as="h2" size="3xl">
                A stay worth slowing down for.
              </Heading>
              <Heading as="h3" size="xl">
                The Catskills, your way.
              </Heading>
              <Text>Body copy in the standard reading size.</Text>
              <Text size="sm" mono>
                MONOSPACED TECHNICAL LABEL
              </Text>
              <p>
                <Link href="#status">Inline link example</Link> ·{" "}
                <Code>token.name</Code> · <Kbd>⌘ K</Kbd>
              </p>
            </div>
          </Example>
        </Section>
        <Section id="status" title="Status and feedback">
          <Example title="Badges and avatars">
            <div className="flex flex-wrap items-center gap-3">
              <Badge>Default</Badge>
              <Badge variant="success">Available</Badge>
              <Badge variant="warn">Pending</Badge>
              <Badge variant="danger">Unavailable</Badge>
              <Avatar initials="UC" />
              <Avatar src="/favicon.ico" alt="Urban Cowboy" />
            </div>
          </Example>
          <Example title="Loading states">
            <div className="flex items-center gap-4">
              <Spinner />
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-8 w-24" />
            </div>
          </Example>
        </Section>
        <Section id="navigation" title="Navigation components">
          <Example title="Navigation primitives">
            <div className="grid gap-4">
              <LogoPill label="Urban Cowboy" href="#overview" />
              <SearchBar placeholder="Search the component library" />
              <Menu>
                <MenuHeader>GUIDES</MenuHeader>
                <MenuList>
                  <MenuItem>
                    <NavButton label="Overview" href="#overview" active />
                  </MenuItem>
                  <MenuExpander label="Components" defaultExpanded>
                    <MenuList>
                      <MenuItem>
                        <NavButton label="Actions" href="#actions" />
                      </MenuItem>
                      <MenuItem>
                        <NavButton label="Forms" href="#forms" />
                      </MenuItem>
                    </MenuList>
                  </MenuExpander>
                </MenuList>
              </Menu>
            </div>
          </Example>
        </Section>
        <Section id="pricing" title="Pricing components">
          <Example title="Pricing card">
            <PricingCard
              name="Stay Awhile"
              features={[
                "Flexible arrival",
                "Breakfast included",
                "Best available room",
              ]}
              ctaLabel="Choose this rate"
              ctaHref="#overview"
            />
          </Example>
        </Section>
        <footer className="mux-gallery-footer">
          URBAN COWBOY · COMPONENT LIBRARY · BUILT WITH FUMADOCS
        </footer>
      </main>
    </div>
  );
}
