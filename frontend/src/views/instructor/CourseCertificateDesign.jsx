import React from "react";
import { useParams } from "react-router-dom";
import Sidebar from "./Partials/Sidebar";
import Header from "./Partials/Header";
import BaseHeader from "../partials/BaseHeader";
import Footer from "../partials/Footer";
import WorkflowStepper from "../../components/WorkflowStepper";
import { useInstructorSidebarCollapse } from "./Partials/useInstructorSidebarCollapse";
import CourseCertificateStudio from "../../components/CourseEdit/CourseCertificateStudio";
import "./CourseCertificateDesign.css";

function CourseCertificateDesign() {
    const { course_id } = useParams();
    const { isSidebarCollapsed } = useInstructorSidebarCollapse();

    return (
        <>
            <BaseHeader />
            <section className="instructor-course-certificate-page">
                <div className="container header-container-aligned">
                    <Header />
                    <div className="row">
                        <Sidebar />
                        <div className={`col-lg-9 col-md-8 col-12 transition-all ${isSidebarCollapsed ? "col-lg-11 col-md-11" : ""}`}>
                            <WorkflowStepper
                                currentStep={5}
                                courseId={course_id}
                            />
                            <CourseCertificateStudio courseId={course_id} isAdmin={false} />
                        </div>
                    </div>
                </div>
            </section>
            <Footer />
        </>
    );
}

export default CourseCertificateDesign;
